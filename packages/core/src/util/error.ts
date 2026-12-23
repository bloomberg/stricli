// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
export class InternalError extends Error {}

export function formatException(exc: unknown): string {
    try {
        if (exc instanceof Error) {
            return exc.stack ?? String(exc);
        }
        return String(exc);
    } catch {
        // Some command loaders throw diagnostic objects without a string conversion.
        try {
            const message: unknown = Object.getOwnPropertyDescriptor(exc, "message")?.value;
            if (typeof message === "string") {
                return message;
            }
        } catch {
            // Formatting must not replace the original command failure.
        }
        return "Unable to format thrown value";
    }
}
