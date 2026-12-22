/** The version from package.json, put in by vite.config.ts. What changed in it is in CHANGELOG.md. */
declare const __KANBAN_VERSION__: string;

/** docs/wiki/<language>/short.md, put in by server/guide.ts. */
declare module 'virtual:guide' {
  const guide: Readonly<Record<'en' | 'ru', string>>;
  export default guide;
}
