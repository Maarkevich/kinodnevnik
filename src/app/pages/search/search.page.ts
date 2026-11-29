import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ModalController } from '@ionic/angular';
import { Subject, debounceTime, distinctUntilChanged, takeUntil } from 'rxjs';
import { MediaSnapshot, WatchedEntry, WatchlistItem } from '../../models/storage.models';
import { CatalogService } from '../../services/catalog.service';
import { DiaryService } from '../../services/diary.service';
import { PosterService } from '../../services/poster.service';
import { RuLocaleService } from '../../services/ru-locale.service';
import { TitleDisplayService } from '../../services/title-display.service';
import { WatchlistService } from '../../services/watchlist.service';
import { searchKeys } from '../../services/title-match';
import { QuickLogComponent, QuickLogDraft } from '../../shared/quick-log/quick-log.component';

const RECENT_KEY = 'kd_recent_searches';

/**
 * Поиск: и по каталогу TMDb, и по собственным данным — названию, меткам,
 * тексту рецензий. Понимает английскую раскладку («abkmv» → «фильм»).
 */
@Component({
  selector: 'app-search',
  templateUrl: './search.page.html',
  styleUrls: ['./search.page.scss'],
  standalone: false,
})
export class SearchPage implements OnInit, OnDestroy {
  query = '';
  items: MediaSnapshot[] = [];
  localEntries: WatchedEntry[] = [];
  localWatchlist: WatchlistItem[] = [];

  loading = false;
  exhausted = false;
  error: string | null = null;
  noKey = false;
  recent: string[] = [];

  private page = 1;
  private readonly input$ = new Subject<string>();
  private readonly destroy$ = new Subject<void>();

  constructor(
    private readonly catalog: CatalogService,
    private readonly diary: DiaryService,
    private readonly watchlist: WatchlistService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly modal: ModalController,
    public readonly poster: PosterService,
    public readonly locale: RuLocaleService,
    private readonly titles: TitleDisplayService,
  ) {}

  async ngOnInit(): Promise<void> {
    await this.titles.load();
    this.noKey = !this.catalog.hasKey();
    this.recent = this.readRecent();

    this.input$
      .pipe(debounceTime(350), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((q) => void this.run(q));

    const params = this.route.snapshot.queryParamMap;
    if (params.get('focus') === '1' || params.get('log') === '1') {
      setTimeout(() => {
        const el = document.querySelector<HTMLInputElement>('.kd-search-input');
        el?.focus();
      }, 150);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.input$.complete();
  }

  onInput(event: Event): void {
    this.query = (event.target as HTMLInputElement).value;
    this.input$.next(this.query.trim());
  }

  useRecent(term: string): void {
    this.query = term;
    this.input$.next(term);
  }

  clear(): void {
    this.query = '';
    this.items = [];
    this.localEntries = [];
    this.localWatchlist = [];
    this.error = null;
  }

  private async run(term: string): Promise<void> {
    this.localSearch(term);

    if (!term) {
      this.items = [];
      this.error = null;
      return;
    }
    if (!this.catalog.hasKey()) {
      this.noKey = true;
      this.items = [];
      return;
    }

    this.loading = true;
    this.page = 1;
    const feed = await this.catalog.search(term, 1);
    this.items = feed.items;
    this.exhausted = feed.exhausted;
    this.error = feed.error;
    this.loading = false;
    this.saveRecent(term);
  }

  async more(): Promise<void> {
    if (this.loading || this.exhausted || !this.query.trim()) {
      return;
    }
    this.loading = true;
    const feed = await this.catalog.search(this.query.trim(), this.page + 1);
    this.page = feed.page;
    this.items = [...this.items, ...feed.items];
    this.exhausted = feed.exhausted;
    this.loading = false;
  }

  /** Локальный поиск по дневнику и «Хочу посмотреть»: название, метки, рецензия. */
  private localSearch(term: string): void {
    const keys = searchKeys(term);
    if (!keys.length) {
      this.localEntries = [];
      this.localWatchlist = [];
      return;
    }
    const match = (hay: string): boolean => {
      const h = hay.toLowerCase();
      return keys.some((k) => k && h.includes(k));
    };

    this.localEntries = this.diary.snapshot
      .filter((e) => {
        const hay = [e.title, e.titleOriginal, e.review ?? '', ...(e.tags ?? [])].join(' ');
        return match(hay);
      })
      .slice(0, 12);

    this.localWatchlist = this.watchlist.snapshot
      .filter((w) => match([w.title, w.titleOriginal ?? ''].join(' ')))
      .slice(0, 12);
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

  openEntry(e: WatchedEntry): void {
    void this.router.navigate(['/', e.media_type, e.id]);
  }

  openWatchlist(w: WatchlistItem): void {
    void this.router.navigate(['/', w.media_type, w.id]);
  }

  async log(item: MediaSnapshot): Promise<void> {
    const draft: QuickLogDraft = {
      id: item.id,
      kind: item.media_type,
      title: item.title,
      titleOriginal: item.titleOriginal,
      titleRu: item.titleRu,
      poster: item.poster,
      snapshot: item,
    };
    const m = await this.modal.create({ component: QuickLogComponent, componentProps: { data: draft }, cssClass: 'kd-sheet-glass' });
    await m.present();
    await m.onWillDismiss();
  }

  trackById(_i: number, x: { id: number }): number {
    return x.id;
  }

  trackByEntry(_i: number, e: WatchedEntry): string {
    return e.entryId;
  }

  trackByKey(_i: number, w: WatchlistItem): string {
    return w.key;
  }

  private readRecent(): string[] {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((x) => typeof x === 'string').slice(0, 8) : [];
    } catch {
      return [];
    }
  }

  private saveRecent(term: string): void {
    this.recent = [term, ...this.recent.filter((x) => x !== term)].slice(0, 8);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(this.recent));
    } catch {
      /* приватный режим — не причина падать */
    }
  }
}
