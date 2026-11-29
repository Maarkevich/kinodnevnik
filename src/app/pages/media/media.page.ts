import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, ModalController, ToastController } from '@ionic/angular';
import { MediaKind, MediaSnapshot } from '../../models/storage.models';
import { CatalogService, MediaDetails } from '../../services/catalog.service';
import { DiaryService } from '../../services/diary.service';
import { PosterService } from '../../services/poster.service';
import { RuLocaleService } from '../../services/ru-locale.service';
import { TitleDisplayService } from '../../services/title-display.service';
import { WatchlistService } from '../../services/watchlist.service';
import { QuickLogComponent, QuickLogDraft } from '../../shared/quick-log/quick-log.component';

/**
 * Карточка тайтла. Локальный снимок показывается всегда, сеть лишь обогащает
 * его — экран не бывает пустым, если тайтл уже есть в дневнике (10.2).
 */
@Component({
  selector: 'app-media',
  templateUrl: './media.page.html',
  styleUrls: ['./media.page.scss'],
  standalone: false,
})
export class MediaPage implements OnInit {
  kind: MediaKind = 'movie';
  id = 0;

  loading = true;
  failed = false;
  noKey = false;
  partial = false;

  snapshot: MediaSnapshot | null = null;
  details: MediaDetails | null = null;
  logsForTitle = 0;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly catalog: CatalogService,
    private readonly diary: DiaryService,
    private readonly watchlist: WatchlistService,
    private readonly modal: ModalController,
    private readonly toast: ToastController,
    private readonly alert: AlertController,
    public readonly poster: PosterService,
    public readonly locale: RuLocaleService,
    private readonly titles: TitleDisplayService,
  ) {}

  /** Страховка на случай, если data не дошла (например, маршрут добавили без неё). */
  private inferFromUrl(): MediaKind {
    const first = (this.router.url ?? '').split('?')[0].split('/').filter(Boolean)[0];
    return first === 'tv' ? 'tv' : 'movie';
  }

  async ngOnInit(): Promise<void> {
    // data наследуется пустым путём дочернего маршрута (paramsInheritanceStrategy
    // 'emptyOnly' по умолчанию) — поэтому читаем именно её.
    const declared = this.route.snapshot.data['mediaKind'];
    this.kind = declared === 'tv' ? 'tv' : declared === 'movie' ? 'movie' : this.inferFromUrl();
    this.id = Number(this.route.snapshot.paramMap.get('id') ?? 0);

    await this.titles.load();
    if (!this.watchlist.snapshot.length) {
      await this.watchlist.load();
    }

    this.noKey = !this.catalog.hasKey();

    const local = await this.catalog.cachedSnapshot(this.kind, this.id);
    if (local) {
      this.snapshot = local;
      this.details = {
        snapshot: local,
        overview: '',
        runtimeMinutes: local.runtime_minutes ?? null,
        seasons: null,
        seasonList: [],
        directors: local.directors ?? [],
        cast: [],
        where: null,
        ruTitleSource: 'none',
      };
      this.partial = true;
      this.loading = false;
    }

    const fresh = await this.catalog.details(this.kind, this.id);
    if (fresh) {
      this.details = fresh;
      this.snapshot = fresh.snapshot;
      this.partial = false;
      this.failed = false;
    } else if (!local) {
      this.failed = true;
    }

    this.logsForTitle = this.diary.snapshot.filter((e) => e.id === this.id && e.media_type === this.kind).length;
    this.loading = false;
  }

  get title() {
    if (!this.snapshot) {
      return { primary: '', secondary: null, overridden: false };
    }
    return this.titles.resolve({
      kind: this.kind,
      id: this.id,
      titleRu: this.snapshot.titleRu,
      titleOriginal: this.snapshot.titleOriginal,
      titleLocalized: this.snapshot.title,
    });
  }

  get year(): string {
    return this.snapshot?.release_date?.slice(0, 4) ?? '';
  }

  get releaseText(): string {
    return this.locale.dateMedium(this.snapshot?.release_date ?? null);
  }

  get votes(): string {
    return this.locale.integer(this.snapshot?.tmdbVoteCount ?? null);
  }

  get communityRating(): string {
    const v = this.snapshot?.tmdbVoteAverage;
    return v ? this.locale.decimal(v, 1) : '';
  }

  get inWatchlist(): boolean {
    return this.watchlist.hasMedia(this.kind, this.id);
  }

  /** «Записать просмотр» — всегда НОВАЯ запись (пересмотр не перетирает прежний). */
  async log(): Promise<void> {
    if (!this.snapshot) {
      return;
    }
    const draft: QuickLogDraft = {
      id: this.id,
      kind: this.kind,
      title: this.snapshot.title,
      titleOriginal: this.snapshot.titleOriginal,
      titleRu: this.snapshot.titleRu,
      poster: this.snapshot.poster,
      snapshot: this.snapshot,
    };
    const m = await this.modal.create({ component: QuickLogComponent, componentProps: { data: draft }, cssClass: 'kd-sheet-glass' });
    await m.present();
    await m.onWillDismiss();
    this.logsForTitle = this.diary.snapshot.filter((e) => e.id === this.id && e.media_type === this.kind).length;
  }

  async toggleWatchlist(): Promise<void> {
    if (!this.snapshot) {
      return;
    }
    const added = await this.watchlist.toggle(this.snapshot);
    const t = await this.toast.create({
      message: added ? 'Добавлено в «Хочу посмотреть»' : 'Убрано из «Хочу посмотреть»',
      duration: 2000,
      position: 'bottom',
      cssClass: 'kd-toast-glass',
    });
    await t.present();
  }

  openSeason(seasonNumber: number): void {
    // навигация обрабатывается routerLink в шаблоне
  }

  /** Ручное русское название — через стилизованный алерт, а не window.prompt. */
  async saveManualTitle(): Promise<void> {
    const alert = await this.alert.create({
      header: 'Русское название',
      message: 'Если источник не дал перевода, впишите свой вариант.',
      cssClass: 'kd-alert-glass',
      inputs: [
        {
          name: 'titleRu',
          type: 'text',
          placeholder: 'Название по-русски',
          value: this.snapshot?.titleRu ?? '',
        },
      ],
      buttons: [
        { text: 'Отмена', role: 'cancel' },
        {
          text: 'Сохранить',
          handler: (data) => {
            const value = String(data?.titleRu ?? '').trim();
            if (value) {
              void this.titles.set(this.kind, this.id, value).then(() => {
                if (this.snapshot) {
                  this.snapshot = { ...this.snapshot, titleRu: value, title: value };
                }
              });
            }
          },
        },
      ],
    });
    await alert.present();
  }
}
