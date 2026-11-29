import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ModalController, ToastController } from '@ionic/angular';
import { Subject, takeUntil } from 'rxjs';
import { DIARY_FILTER_LABELS } from '../../data/collections.config';
import { MediaSnapshot, WatchedEntry, WatchlistItem } from '../../models/storage.models';
import { DiaryService, DiaryFilter, DiarySort } from '../../services/diary.service';
import { PosterService } from '../../services/poster.service';
import { RuLocaleService } from '../../services/ru-locale.service';
import { TitleDisplayService } from '../../services/title-display.service';
import { WatchlistService } from '../../services/watchlist.service';
import { QuickLogComponent, QuickLogDraft } from '../../shared/quick-log/quick-log.component';

interface DayGroup {
  key: string;
  label: string;
  entries: WatchedEntry[];
}

interface MonthGroup {
  key: string;
  label: string;
  days: DayGroup[];
}

/**
 * Дневник — главный экран. Собирается из локальных данных и потому не бывает
 * пустым при офлайне или 500 от API (спецификация, 6.2).
 */
@Component({
  selector: 'app-diary',
  templateUrl: './diary.page.html',
  styleUrls: ['./diary.page.scss'],
  standalone: false,
})
export class DiaryPage implements OnInit, OnDestroy {
  loading = true;
  entries: WatchedEntry[] = [];
  active: WatchedEntry[] = [];
  watchlist: WatchlistItem[] = [];
  months: MonthGroup[] = [];

  filter: DiaryFilter = 'all';
  sort: DiarySort = 'date_desc';

  readonly filterLabels = DIARY_FILTER_LABELS;
  readonly filters: DiaryFilter[] = ['all', 'movie', 'tv', 'animation', 'anime', 'kdrama'];
  readonly sorts: { id: DiarySort; label: string }[] = [
    { id: 'date_desc', label: 'Сначала новые' },
    { id: 'date_asc', label: 'Сначала старые' },
    { id: 'rating_desc', label: 'По оценке' },
    { id: 'title_asc', label: 'По алфавиту' },
  ];

  stats = { total: 0, today: 0, week: 0, streak: 0 };

  private readonly destroy$ = new Subject<void>();

  constructor(
    private readonly diary: DiaryService,
    private readonly watchlistService: WatchlistService,
    private readonly router: Router,
    private readonly modal: ModalController,
    private readonly toast: ToastController,
    public readonly poster: PosterService,
    public readonly locale: RuLocaleService,
    private readonly titles: TitleDisplayService,
  ) {}

  async ngOnInit(): Promise<void> {
    await this.titles.load();

    this.diary.entries$.pipe(takeUntil(this.destroy$)).subscribe((list) => {
      this.entries = list;
      this.rebuild();
      this.loading = false;
    });
    this.watchlistService.items$.pipe(takeUntil(this.destroy$)).subscribe((list) => (this.watchlist = list));

    await this.diary.load();
    await this.watchlistService.load();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  setFilter(f: DiaryFilter): void {
    this.filter = f;
    this.rebuild();
  }

  setSort(event: Event): void {
    this.sort = (event.target as HTMLSelectElement).value as DiarySort;
    this.rebuild();
  }

  private rebuild(): void {
    const visible = this.diary.filterAndSort(this.entries, this.filter, this.sort);
    this.active = this.diary.active(this.entries);
    this.stats = this.diary.stats(this.entries);
    this.months = this.group(visible);
  }

  /** Группировка по месяцам, внутри — по дням (спецификация, 6.2). */
  private group(list: WatchedEntry[]): MonthGroup[] {
    const months = new Map<string, MonthGroup>();
    for (const e of list) {
      const iso = e.watchedAt && !e.dateUnknown ? e.watchedAt : (e.createdAt || '').slice(0, 10);
      const d = iso ? new Date(iso) : new Date();
      const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      let month = months.get(mKey);
      if (!month) {
        month = { key: mKey, label: this.locale.monthYear(d), days: [] };
        months.set(mKey, month);
      }
      const dKey = e.dateUnknown ? `${mKey}-na` : iso;
      let day = month.days.find((x) => x.key === dKey);
      if (!day) {
        day = { key: dKey, label: e.dateUnknown ? 'без даты' : this.locale.dayShort(d), entries: [] };
        month.days.push(day);
      }
      day.entries.push(e);
    }
    return [...months.values()];
  }

  titleOf(e: WatchedEntry) {
    return this.titles.resolve({
      kind: e.media_type,
      id: e.id,
      titleRu: e.titleRu,
      titleOriginal: e.titleOriginal,
      titleLocalized: e.title,
    });
  }

  /** «+» в шапке: быстрый выбор тайтла через поиск, а не пустая запись. */
  create(): void {
    void this.router.navigate(['/search'], { queryParams: { log: '1' } });
  }

  openEntry(e: WatchedEntry): void {
    void this.router.navigate(['/', e.media_type, e.id]);
  }

  /** Правка конкретной записи: entryId передаётся явно (иначе правилась последняя). */
  async edit(e: WatchedEntry): Promise<void> {
    const draft: QuickLogDraft = {
      entryId: e.entryId,
      id: e.id,
      kind: e.media_type,
      title: e.title,
      titleOriginal: e.titleOriginal,
      titleRu: e.titleRu,
      poster: e.poster_path,
      snapshot: e.snapshot,
    };
    const m = await this.modal.create({ component: QuickLogComponent, componentProps: { data: draft }, cssClass: 'kd-sheet-glass' });
    await m.present();
    await m.onWillDismiss();
  }

  async complete(e: WatchedEntry): Promise<void> {
    await this.diary.complete(e.entryId);
    await this.notify('Просмотр завершён');
  }

  async remove(e: WatchedEntry): Promise<void> {
    const removed = await this.diary.remove(e.entryId);
    if (!removed) {
      return;
    }
    const t = await this.toast.create({
      message: 'Запись удалена',
      duration: 4000,
      position: 'bottom',
      cssClass: 'kd-toast-glass',
      buttons: [
        {
          text: 'Вернуть',
          handler: () => {
            void this.diary.restore(removed);
          },
        },
      ],
    });
    await t.present();
  }

  // ── «Хочу посмотреть» ───────────────────────────────────────────────────

  openWatchlist(w: WatchlistItem): void {
    void this.router.navigate(['/', w.media_type, w.id]);
  }

  /** Записать просмотр из «Хочу посмотреть» — это НОВАЯ запись, не правка. */
  async logWatchlist(w: WatchlistItem, event: Event): Promise<void> {
    event.stopPropagation();
    const draft: QuickLogDraft = {
      id: w.id,
      kind: w.media_type,
      title: w.title,
      titleOriginal: w.titleOriginal,
      titleRu: w.titleRu ?? null,
      poster: w.poster_path,
      snapshot: w.snapshot ?? this.snapshotFromItem(w),
    };
    const m = await this.modal.create({ component: QuickLogComponent, componentProps: { data: draft }, cssClass: 'kd-sheet-glass' });
    await m.present();
    await m.onWillDismiss();
  }

  async removeWatchlist(w: WatchlistItem, event: Event): Promise<void> {
    event.stopPropagation();
    const removed = await this.watchlistService.remove(w.key);
    if (!removed) {
      return;
    }
    const t = await this.toast.create({
      message: 'Убрано из «Хочу посмотреть»',
      duration: 4000,
      position: 'bottom',
      cssClass: 'kd-toast-glass',
      buttons: [
        {
          text: 'Вернуть',
          handler: () => {
            if (removed.snapshot) {
              void this.watchlistService.add(removed.snapshot);
            }
          },
        },
      ],
    });
    await t.present();
  }

  trackByEntry(_i: number, e: WatchedEntry): string {
    return e.entryId;
  }

  trackByKey(_i: number, x: { key: string }): string {
    return x.key;
  }

  trackByWatchlist(_i: number, w: WatchlistItem): string {
    return w.key;
  }

  private snapshotFromItem(w: WatchlistItem): MediaSnapshot {
    return {
      id: w.id,
      media_type: w.media_type,
      title: w.title,
      titleOriginal: w.titleOriginal ?? w.title,
      titleRu: w.titleRu ?? null,
      poster: w.poster_path,
      backdrop: null,
      release_date: null,
      genres: [],
      genreIds: [],
      directors: [],
      tmdbVoteAverage: null,
      tmdbVoteCount: null,
      original_language: null,
      production_countries: [],
    };
  }

  private async notify(message: string): Promise<void> {
    const t = await this.toast.create({ message, duration: 2200, position: 'bottom', cssClass: 'kd-toast-glass' });
    await t.present();
  }
}
