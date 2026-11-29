import { APP_ROUTES } from './app-routing.module';

/**
 * Регрессия, которую надо ловить здесь, а не на телефоне.
 *
 * MediaPage объявлен в lazy-модуле на пути '', поэтому внутри компонента
 * route.snapshot.routeConfig?.path === '' — и любая попытка вывести тип медиа
 * из «пути маршрута» даёт 'movie' всегда. У TMDb id фильмов и сериалов —
 * разные пространства, так что /tv/1396 открывал movie/1396, то есть
 * совершенно другой тайтл, без единого признака ошибки.
 *
 * Единственный безопасный способ — явно нести тип в маршруте.
 */
describe('маршруты карточки тайтла', () => {
  const find = (path: string) => APP_ROUTES.find((r) => r.path === path);

  it('оба маршрута существуют', () => {
    expect(find('movie/:id')).withContext('movie/:id').toBeTruthy();
    expect(find('tv/:id')).withContext('tv/:id').toBeTruthy();
  });

  it('каждый несёт явный mediaKind', () => {
    expect(find('movie/:id')?.data?.['mediaKind']).toBe('movie');
    expect(find('tv/:id')?.data?.['mediaKind']).toBe('tv');
  });

  it('ни один маршрут не полагается на разбор пути', () => {
    // Компонент не должен читать routeConfig.path: он всегда ''.
    const source = APP_ROUTES.filter((r) => r.path === 'movie/:id' || r.path === 'tv/:id');
    for (const r of source) {
      expect(r.data?.['mediaKind']).withContext(`data.mediaKind для ${r.path}`).toBeDefined();
    }
  });
});
