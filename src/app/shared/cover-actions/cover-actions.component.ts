import { Component, OnInit } from '@angular/core';
import { ModalController, ToastController } from '@ionic/angular';
import { MediaSnapshot } from '../../models/storage.models';
import { PosterService } from '../../services/poster.service';
import { TitleDisplayService } from '../../services/title-display.service';
import { WatchlistService } from '../../services/watchlist.service';

/**
 * Лист действий по обложке (кнопка «+» в углу карточки).
 *
 * Два выбора: «Записать просмотр» (открывает лист быстрой записи) и
 * «Хочу посмотреть» (кладёт тайтл в отложенные). Лист сам решает второе
 * действие и возвращает результат первого вызывающему компоненту.
 */
@Component({
  selector: 'kd-cover-actions',
  standalone: false,
  template: `
    <div class="kd-ca">
      <div class="kd-ca-head">
        <div class="kd-ca-poster kd-poster-interactive">
          <img *ngIf="data.poster" [src]="poster.url(data.poster, 'poster')" [alt]="title.primary" kdImgFallback [kdImgLabel]="title.primary" />
          <div *ngIf="!data.poster" class="kd-poster-fallback">{{ poster.initial(title.primary) }}</div>
        </div>
        <div class="kd-ca-names">
          <div class="kd-ca-title">{{ title.primary }}</div>
          <div class="kd-ca-original" *ngIf="title.secondary">{{ title.secondary }}</div>
          <div class="kd-ca-year" *ngIf="year">{{ year }}</div>
        </div>
      </div>

      <button type="button" class="kd-ca-btn kd-ca-btn--primary" (click)="log()">
        <ion-icon name="checkmark-circle-outline" aria-hidden="true"></ion-icon>
        <span>Записать просмотр</span>
      </button>

      <button type="button" class="kd-ca-btn" [class.is-active]="inList" (click)="toggleWatchlist()">
        <ion-icon [name]="inList ? 'bookmark' : 'bookmark-outline'" aria-hidden="true"></ion-icon>
        <span>{{ inList ? 'Убрать из «Хочу посмотреть»' : 'Хочу посмотреть' }}</span>
      </button>

      <button type="button" class="kd-ca-cancel" (click)="close()">Отмена</button>
    </div>
  `,
  styles: [`
    .kd-ca { padding: 18px 16px calc(16px + env(safe-area-inset-bottom)); }
    .kd-ca-head { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; }
    .kd-ca-poster { flex: 0 0 56px; width: 56px; aspect-ratio: 2 / 3; border-radius: var(--kd-r-md); overflow: hidden; background: var(--kd-bg-sunken); }
    .kd-ca-poster img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .kd-ca-names { min-width: 0; }
    .kd-ca-title { font-size: var(--kd-fs-card); font-weight: 800; line-height: 1.25; }
    .kd-ca-original { font-size: var(--kd-fs-small); color: var(--kd-text-muted); margin-top: 2px; }
    .kd-ca-year { font-size: var(--kd-fs-small); color: var(--kd-text-secondary); margin-top: 2px; }
    .kd-ca-btn {
      display: flex; align-items: center; gap: 10px; width: 100%;
      min-height: 52px; padding: 0 16px; margin-bottom: 10px;
      border-radius: var(--kd-r-md); border: 1px solid var(--kd-border);
      background: var(--kd-bg-elevated); color: var(--kd-text);
      font-family: var(--kd-font-sans); font-size: var(--kd-fs-body); font-weight: 700;
      cursor: pointer; text-align: left;
    }
    .kd-ca-btn ion-icon { font-size: 22px; color: var(--kd-accent); }
    .kd-ca-btn--primary { background: var(--kd-accent-dim); border-color: var(--kd-accent); }
    .kd-ca-btn.is-active { border-color: var(--kd-accent); color: var(--kd-accent); }
    .kd-ca-cancel {
      width: 100%; min-height: 44px; border: 0; background: transparent;
      color: var(--kd-text-secondary); font-family: var(--kd-font-sans);
      font-size: var(--kd-fs-small); font-weight: 700; cursor: pointer;
    }
  `],
})
export class CoverActionsComponent implements OnInit {
  /** Заполняется Ionic через componentProps (присваивается на экземпляр). */
  data!: MediaSnapshot;

  constructor(
    private readonly modal: ModalController,
    private readonly toast: ToastController,
    private readonly watchlist: WatchlistService,
    public readonly poster: PosterService,
    private readonly titles: TitleDisplayService,
  ) {}

  async ngOnInit(): Promise<void> {
    await this.titles.load();
    if (!this.watchlist.snapshot.length) {
      await this.watchlist.load();
    }
  }

  get title() {
    if (!this.data) {
      return { primary: '', secondary: null, overridden: false };
    }
    return this.titles.resolve({
      kind: this.data.media_type,
      id: this.data.id,
      titleRu: this.data.titleRu,
      titleOriginal: this.data.titleOriginal,
      titleLocalized: this.data.title,
    });
  }

  get year(): string {
    return this.data?.release_date?.slice(0, 4) ?? '';
  }

  get inList(): boolean {
    return !!this.data && this.watchlist.hasMedia(this.data.media_type, this.data.id);
  }

  log(): void {
    void this.modal.dismiss({ action: 'log' });
  }

  async toggleWatchlist(): Promise<void> {
    const added = await this.watchlist.toggle(this.data);
    const t = await this.toast.create({
      message: added ? 'Добавлено в «Хочу посмотреть»' : 'Убрано из «Хочу посмотреть»',
      duration: 2000,
      position: 'bottom',
      cssClass: 'kd-toast-glass',
    });
    await t.present();
    await this.modal.dismiss({ action: 'watchlist', added });
  }

  close(): void {
    void this.modal.dismiss();
  }
}
