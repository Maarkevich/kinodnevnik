import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { MediaSnapshot, WatchlistItem } from '../models/storage.models';
import { mediaKey } from '../utils/keys';
import { DbService } from './db.service';
import { SyncService } from './sync.service';

/**
 * «Хочу посмотреть» (отложенные).
 *
 * Данные живут в store `watchlist` — том же, что носит синхронизация, поэтому
 * список переносится между устройствами бэкапом без отдельного кода.
 * Удаление пишет надгробие: иначе импорт с другого устройства вернул бы
 * удалённый тайтл (спецификация, 9.3).
 */
@Injectable({ providedIn: 'root' })
export class WatchlistService {
  private readonly subject = new BehaviorSubject<WatchlistItem[]>([]);
  readonly items$: Observable<WatchlistItem[]> = this.subject.asObservable();

  constructor(
    private readonly db: DbService,
    private readonly sync: SyncService,
  ) {}

  get snapshot(): WatchlistItem[] {
    return this.subject.value;
  }

  async load(): Promise<WatchlistItem[]> {
    const list = await this.db.run('watchlist', 'readonly', (tx) => this.db.all<WatchlistItem>(tx, 'watchlist'));
    const sorted = [...list].sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
    this.subject.next(sorted);
    return sorted;
  }

  has(key: string): boolean {
    return this.subject.value.some((i) => i.key === key);
  }

  hasMedia(kind: MediaSnapshot['media_type'], id: number): boolean {
    return this.has(mediaKey(kind, id));
  }

  async add(snapshot: MediaSnapshot): Promise<WatchlistItem> {
    const now = new Date().toISOString();
    const key = mediaKey(snapshot.media_type, snapshot.id);
    const existing = this.subject.value.find((i) => i.key === key);
    const item: WatchlistItem = {
      key,
      id: snapshot.id,
      media_type: snapshot.media_type,
      title: snapshot.title,
      titleOriginal: snapshot.titleOriginal,
      titleRu: snapshot.titleRu,
      poster_path: snapshot.poster,
      addedAt: existing?.addedAt ?? now,
      updatedAt: now,
      snapshot,
    };
    await this.db.run('watchlist', 'readwrite', (tx) => this.db.put(tx, 'watchlist', item));
    await this.load();
    return item;
  }

  async remove(key: string): Promise<WatchlistItem | null> {
    const target = this.subject.value.find((i) => i.key === key);
    if (!target) {
      return null;
    }
    await this.db.run('watchlist', 'readwrite', (tx) => this.db.del(tx, 'watchlist', key));
    await this.sync.recordDeletion('watchlist', key, target.updatedAt);
    await this.load();
    return target;
  }

  /** Добавить, если нет; убрать, если есть. Возвращает true, если добавили. */
  async toggle(snapshot: MediaSnapshot): Promise<boolean> {
    const key = mediaKey(snapshot.media_type, snapshot.id);
    if (this.has(key)) {
      await this.remove(key);
      return false;
    }
    await this.add(snapshot);
    return true;
  }
}
