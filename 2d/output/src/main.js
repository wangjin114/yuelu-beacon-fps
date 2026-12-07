/**
 * Classic script entry point.
 *
 * The build emits one `output/game.js` with no module syntax, so `index.html`
 * runs straight from disk without a bundler or a local server.
 */
import { App } from './app/App.js';
(() => {
    // Expose the singleton for debugging and for the headless smoke test.
    const scope = globalThis;
    const boot = () => {
        const app = App.instance;
        scope.yuelu = app;
        app.main();
    };
    document.addEventListener('contextmenu', e => e.preventDefault());
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', boot);
    else
        boot();
})();
