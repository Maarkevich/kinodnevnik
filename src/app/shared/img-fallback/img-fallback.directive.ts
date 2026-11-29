import { Directive, ElementRef, Input, booleanAttribute } from '@angular/core';

/**
 * Заглушка для картинки, которую не удалось загрузить.
 *
 * Почему директива, а не `(error)` в каждом шаблоне: случай «путь в данных
 * есть, а картинка не пришла» отличается от «пути нет». Второй шаблоны уже
 * закрывают через `*ngIf="!poster_path"`, а первый без обработки ошибки даёт
 * битый `<img>` с alt-текстом поверх строки ленты — и проявляется это именно
 * офлайн, то есть тогда, когда проверить труднее всего (спецификация, 21.7).
 *
 * Картинка может перестать грузиться по трём штатным причинам: офлайн и её
 * ещё нет в кэше; TMDb убрал файл; кэш переполнен и картинку вытеснили LRU.
 *
 * Заглушка — SVG data-URI того же aspect-ratio, поэтому сетка не «прыгает»,
 * а alt остаётся: скринридер по-прежнему читает название тайтла.
 */
@Directive({
  selector: 'img[kdImgFallback]',
  standalone: false,
})
export class ImgFallbackDirective {
  /** Название тайтла: от него берётся первая буква в заглушку. */
  @Input() kdImgLabel = '';

  @Input({ transform: booleanAttribute }) kdImgFallback = false;

  private readonly el: HTMLImageElement;

  constructor(host: ElementRef<HTMLImageElement>) {
    this.el = host.nativeElement;
    this.el.addEventListener('error', this.substitute);
  }

  private readonly substitute = (): void => {
    const letter = (this.kdImgLabel || '?').trim().charAt(0).toUpperCase() || '?';
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150" preserveAspectRatio="none">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0" stop-color="#212529"/><stop offset="1" stop-color="#101315"/>` +
      `</linearGradient></defs>` +
      `<rect width="100" height="150" fill="url(#g)"/>` +
      `<text x="50" y="90" font-family="system-ui,sans-serif" font-size="52" ` +
      `font-weight="700" text-anchor="middle" fill="#49effb">${escapeXml(letter)}</text></svg>`;

    // Повторный error на самой заглушке исключён: data-URI не может не загрузиться,
    // но слушатель снимаем на всякий случай.
    this.el.removeEventListener('error', this.substitute);
    this.el.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    this.el.classList.add('is-fallback');
  };
}

function escapeXml(value: string): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  return value.replace(/[&<>"']/g, (c) => map[c]);
}
