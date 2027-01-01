// src/entry.client.tsx

import { onlyIfAllowed, withoutSessions } from "@wavyn/core/lib/errorReports";
import * as Sentry from "@sentry/react";
import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";

import { SENTRY_DSN, SENTRY_RELEASE } from "@/lib/sentry";

if (SENTRY_DSN) {
    Sentry.init({
        dsn: SENTRY_DSN,
        release: SENTRY_RELEASE,
        environment: "production",
        integrations: withoutSessions,
        beforeSend: onlyIfAllowed,
        // Ni siquiera cuántos no se han enviado
        sendClientReports: false,
        initialScope: { tags: { process: "page" } }
    });
}

startTransition(() => {
    hydrateRoot(
        document,
        <StrictMode>
            <HydratedRouter />
        </StrictMode>
    );
});
