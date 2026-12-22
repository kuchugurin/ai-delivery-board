import { count } from '../i18n/index.ts';

/** "1 card", "3 cards". */
export const pluralCards = (n: number) => count(n, ['card', 'cards'], ['карточка', 'карточки', 'карточек']);
export const pluralFiles = (n: number) => count(n, ['file', 'files'], ['файл', 'файла', 'файлов']);
export const pluralCommits = (n: number) => count(n, ['commit', 'commits'], ['коммит', 'коммита', 'коммитов']);
