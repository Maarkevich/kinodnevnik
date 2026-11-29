import { Component, OnInit } from '@angular/core';
import { ToastController } from '@ionic/angular';
import { AppSettings } from '../../models/storage.models';
import { APP_VERSION } from '../../../environments/version';
import { CatalogService } from '../../services/catalog.service';
import { DiaryService } from '../../services/diary.service';
import { SettingsService } from '../../services/settings.service';
import { StorageQuotaService, StorageInfo } from '../../services/storage-quota.service';
import { SyncService, ImportReport } from '../../services/sync.service';
import { TitleDisplayService } from '../../services/title-display.service';
import { TmdbService } from '../../services/tmdb.service';
import { WatchlistService } from '../../services/watchlist.service';
import { TitleOverride } from '../../models/storage.models';

/**
 * Настройки: ключ TMDb, отображение, синхронизация, хранилище, о приложении.
 */
@Component({
  selector: 'app-settings',
  templateUrl: './settings.page.html',
  styleUrls: ['./settings.page.scss'],
  standalone: false,
})
export class SettingsPage implements OnInit {
  keyInput = '';
  keyStatus: { ok: boolean | null; message: string } = { ok: null, message: '' };
  checking = false;
  busy = false;

  report: ImportReport | null = null;
  lastExport = '';
  storage: StorageInfo = { usage: null, quota: null, ratio: null, persisted: null, supported: false };
  overrides: TitleOverride[] = [];

  readonly version = APP_VERSION;

  constructor(
    private readonly settings: SettingsService,
    private readonly sync: SyncService,
    private readonly tmdb: TmdbService,
    private readonly catalog: CatalogService,
    private readonly diary: DiaryService,
    private readonly watchlist: WatchlistService,
    public readonly quota: StorageQuotaService,
    private readonly titles: TitleDisplayService,
    private readonly toast: ToastController,
  ) {}

  async ngOnInit(): Promise<void> {
    await this.settings.load();
    this.keyInput = this.settings.value.tmdbApiKey ?? '';
    this.storage = await this.quota.info();
    await this.titles.load();
    this.overrides = this.titles.list();
    try {
      this.lastExport = localStorage.getItem('kd_last_export') ?? '';
    } catch {
      this.lastExport = '';
    }
  }

  get current(): AppSettings {
    return this.settings.value;
  }

  get hapticsSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  async saveKey(): Promise<void> {
    const value = this.keyInput.trim();
    await this.settings.patch({ tmdbApiKey: value || undefined });
    this.keyStatus = { ok: value ? true : null, message: value ? 'Ключ сохранён на этом устройстве.' : 'Ключ удалён.' };
  }

  async checkKey(): Promise<void> {
    this.checking = true;
    const value = this.keyInput.trim();
    if (!value) {
      this.keyStatus = { ok: false, message: 'Введите ключ.' };
      this.checking = false;
      return;
    }
    await this.settings.patch({ tmdbApiKey: value });
    const ok = await this.tmdb.verifyKey();
    this.keyStatus = ok
      ? { ok: true, message: 'Ключ работает.' }
      : { ok: false, message: 'Ключ не принят TMDb. Проверьте значение.' };
    this.checking = false;
  }

  async setOriginalMode(value: string): Promise<void> {
    const mode = value === 'always' || value === 'never' ? value : 'mismatch';
    await this.settings.patch({ originalTitleMode: mode });
  }

  async setFade(value: boolean): Promise<void> {
    await this.settings.patch({ fadeWatched: value });
  }

  async setAdult(value: boolean): Promise<void> {
    await this.settings.patch({ includeAdult: value });
  }

  async setHaptics(value: boolean): Promise<void> {
    await this.settings.patch({ hapticsEnabled: value });
  }

  /** Сколько обложек в ряд в подборках и поиске. */
  async setGridColumns(value: string): Promise<void> {
    const columns = Number(value) === 2 ? 2 : 3;
    await this.settings.patch({ gridColumns: columns });
  }

  async exportBackup(): Promise<void> {
    this.busy = true;
    try {
      const { blob, filename } = await this.sync.exportFile();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      this.lastExport = new Date().toLocaleString('ru');
      try {
        localStorage.setItem('kd_last_export', this.lastExport);
      } catch {
        /* noop */
      }
    } finally {
      this.busy = false;
    }
  }

  async importBackup(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    this.busy = true;
    try {
      const bundle = await this.sync.readBackupFile(file);
      this.report = await this.sync.importBundle(bundle);
      // Настройки из копии сливаются (episodeWatched объединяется), ключ не трогаем.
      await this.settings.mergeIncoming(bundle.settings ?? undefined);
      await this.diary.load();
      await this.watchlist.load();
      await this.notify('Импорт завершён');
    } catch (e) {
      await this.notify(e instanceof Error ? e.message : 'Не удалось прочитать файл');
    } finally {
      this.busy = false;
    }
  }

  async undoImport(): Promise<void> {
    if (!this.report) {
      return;
    }
    this.busy = true;
    try {
      const ok = await this.sync.undoImport(this.report.snapshotId);
      if (ok) {
        this.report = null;
        // Перечитываем настройки и списки: откат вернул прежнее состояние.
        await this.settings.reload();
        this.keyInput = this.settings.value.tmdbApiKey ?? '';
        await this.diary.load();
        await this.watchlist.load();
        await this.notify('Импорт отменён');
      }
    } finally {
      this.busy = false;
    }
  }

  async clearApiCache(): Promise<void> {
    const n = await this.quota.clearApiCache();
    this.storage = await this.quota.info();
    await this.notify(`Кэш TMDb очищен: ${n}`);
  }

  async persist(): Promise<void> {
    await this.quota.requestPersist();
    this.storage = await this.quota.info();
  }

  async removeOverride(o: TitleOverride): Promise<void> {
    const [kind, id] = o.mediaKey.split(':');
    await this.titles.remove(kind === 'tv' ? 'tv' : 'movie', Number(id));
    this.overrides = this.titles.list();
  }

  reasonLabel(reason: string): string {
    switch (reason) {
      case 'userEdited-local':
        return 'оставлена ваша правка';
      case 'userEdited-incoming':
        return 'взята правка из файла';
      case 'lww-incoming':
        return 'взята более свежая версия из файла';
      case 'lww-local':
        return 'оставлена более свежая локальная версия';
      default:
        return 'оставлена локальная версия';
    }
  }

  private async notify(message: string): Promise<void> {
    const t = await this.toast.create({ message, duration: 2600, position: 'bottom', cssClass: 'kd-toast-glass' });
    await t.present();
  }
}
