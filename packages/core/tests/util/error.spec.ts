// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports
import { formatException } from "../../src/util/error";

describe("formatException", () => {
    it("preserves an Error stack", () => {
        const error = new Error("Command failed");
        expect(formatException(error)).to.equal(error.stack);
    });

    it("preserves a string exception", () => {
        expect(formatException("Command failed")).to.equal("Command failed");
    });

    it("keeps a diagnostic message when the object has no prototype", () => {
        const diagnostic = { __proto__: null, message: "Unable to load command" };
        expect(formatException(diagnostic)).to.equal("Unable to load command");
    });

    it("gives a fallback when there is no printable message", () => {
        expect(formatException({ __proto__: null })).to.equal("Unable to format thrown value");
    });
});
