import { Component, Input } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { MediaSnapshot } from '../../models/storage.models';
import { PosterService } from '../../services/poster.service';
import { RuLocaleService } from '../../services/ru-locale.service';
import { TitleDisplayService } from '../../services/title-display.service';
import { WatchlistService } from '../../services/watchlist.service';
import { CoverActionsComponent } from '../cover-actions/cover-actions.component';
import { QuickLogComponent, QuickLogDraft } from '../quick-log/quick-log.component';

/**
 * Карточка постера. Единая для лент, подборок и поиска.
 *
 * Навигация — через routerLink: он сам подставляет <base href> в href
 * (поэтому «открыть в новой вкладке» работает и на GitHub Pages в подпапке),
 * сохраняет SPA-переход и нативно поддерживает ctrl/среднюю кнопку.
 * Кнопка «+» в правом верхнем углу открывает лист действий.
 */
@Component({
  selector: 'kd-media-card',
  template: `
    <a class="kd-media-card" [routerLink]="['/', snapshot.media_type, snapshot.id]">
      <div class="kd-media-card-image kd-poster-interactive">
        <img
          *ngIf="snapshot.poster; else fallback"
          [src]="poster.url(snapshot.poster, 'poster')"
          [alt]="title.primary"
          loading="lazy"
          decoding="async" kdImgFallback [kdImgLabel]="title.primary" />
        <ng-template #fallback>
          <div class="kd-poster-fallback" aria-hidden="true">{{ poster.initial(title.primary) }}</div>
        </ng-template>

        <span class="kd-media-card-kind">{{ kindLabel }}</span>

        <button
          type="button"
          class="kd-media-card-add"
          [class.is-active]="inList"
          (click)="onAdd($event)"
          [attr.aria-label]="inList ? 'В списке «Хочу посмотреть» — изменить' : 'Добавить: записать просмотр или хочу посмотреть'"
        >
          <ion-icon [name]="inList ? 'checkmark' : 'add'" aria-hidden="true"></ion-icon>
        </button>

        <span class="kd-media-card-rating" *ngIf="snapshot.tmdbVoteAverage"
          >{{ rating }}<ion-icon name="star" aria-hidden="true"></ion-icon
        ></span>
      </div>

      <div class="kd-media-card-title">{{ title.primary }}</div>
      <div class="kd-media-card-original" *ngIf="title.secondary">{{ title.secondary }}</div>
    </a>
  `,
  styleUrls: ['./media-card.component.scss'],
  standalone: false,
})
export class MediaCardComponent {
  @Input({ required: true }) snapshot!: MediaSnapshot;

  constructor(
    public readonly poster: PosterService,
    public readonly titles: TitleDisplayService,
    private readonly locale: RuLocaleService,
    private readonly watchlist: WatchlistService,
    private readonly modal: ModalController,
  ) {}

  get title() {
    return this.titles.resolve({
      kind: this.snapshot.media_type,
      id: this.snapshot.id,
      titleRu: this.snapshot.titleRu,
      titleOriginal: this.snapshot.titleOriginal,
      titleLocalized: this.snapshot.title,
    });
  }

  get rating(): string {
    return this.locale.decimal(this.snapshot.tmdbVoteAverage ?? 0, 1);
  }

  get inList(): boolean {
    return this.watchlist.hasMedia(this.snapshot.media_type, this.snapshot.id);
  }

  get kindLabel(): string {
    const genres = this.snapshot.genreIds ?? [];
    const lang = (this.snapshot.original_language ?? '').toLowerCase();
    if (this.snapshot.media_type === 'tv' && lang === 'ja' && genres.includes(16)) {
      return 'Аниме';
    }
    if (this.snapshot.media_type === 'tv' && (lang === 'ko' || lang === 'zh' || lang === 'th')) {
      return 'Дорама';
    }
    if (genres.includes(16)) {
      return this.snapshot.media_type === 'tv' ? 'Мультсериал' : 'Мультфильм';
    }
    return this.snapshot.media_type === 'tv' ? 'Сериал' : 'Фильм';
  }

  /** «+»: лист действий. Клик не должен уводить на карточку тайтла. */
  async onAdd(event: Event): Promise<void> {
    event.preventDefault();
    event.stopPropagation();

    const m = await this.modal.create({
      component: CoverActionsComponent,
      componentProps: { data: this.snapshot },
      cssClass: 'kd-sheet-glass',
    });
    await m.present();
    const { data } = await m.onWillDismiss<{ action?: string }>();
    if (data?.action === 'log') {
      await this.openLog();
    }
  }

  private async openLog(): Promise<void> {
    const draft: QuickLogDraft = {
      id: this.snapshot.id,
      kind: this.snapshot.media_type,
      title: this.snapshot.title,
      titleOriginal: this.snapshot.titleOriginal,
      titleRu: this.snapshot.titleRu,
      poster: this.snapshot.poster,
      snapshot: this.snapshot,
    };
    const m = await this.modal.create({ component: QuickLogComponent, componentProps: { data: draft }, cssClass: 'kd-sheet-glass' });
    await m.present();
    await m.onWillDismiss();
  }
}
