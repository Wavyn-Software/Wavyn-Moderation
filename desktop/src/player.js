// In the players of Twitch and Kick (window.rs): the volume stays as the user left it, also after closing the app. Each one
// has its own, and Kick always starts with the same.
(() => {
    if (window.top === window || !["player.twitch.tv", "player.kick.com"].includes(location.hostname)) return;

    const KEY = "wavyn.volume";
    /** Until the user touches the player, its changes are its own: they are undone, but not forever. */
    const MAX_RESTORES = 20;

    let touched = false;
    let restores = 0;

    function saved() {
        try {
            const { volume, muted } = JSON.parse(localStorage.getItem(KEY));

            return volume >= 0 && volume <= 1 ? { volume, muted: muted === true } : null;
        } catch {
            return null;
        }
    }

    function restore(video) {
        const last = saved();

        if (!last || (video.muted === last.muted && Math.abs(video.volume - last.volume) < 0.005)) return;
        if (++restores > MAX_RESTORES) return;

        video.volume = last.volume;
        video.muted = last.muted;
    }

    function onChange({ target }) {
        if (!(target instanceof HTMLVideoElement)) return;
        if (!touched) return restore(target);

        try {
            localStorage.setItem(KEY, JSON.stringify({ volume: target.volume, muted: target.muted }));
        } catch {
            // Without storage, only until the app closes
        }
    }

    for (const type of ["pointerdown", "keydown", "wheel"]) {
        addEventListener(type, event => (touched ||= event.isTrusted), { capture: true, passive: true });
    }
    // They don't bubble, but they can be captured
    document.addEventListener("volumechange", onChange, true);
    for (const type of ["loadedmetadata", "playing"]) {
        document.addEventListener(type, ({ target }) => !touched && target instanceof HTMLVideoElement && restore(target), true);
    }
})();
