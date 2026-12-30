// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.

export const defaultHelpSectionOrder = ["usage", "description", "aliases", "flags", "arguments", "commands"] as const;

export type HelpSection = (typeof defaultHelpSectionOrder)[number];

export type HelpSections = Partial<Record<HelpSection, readonly string[]>>;

/**
 * @internal
 */
function isValidHelpSectionOrder(order: unknown): order is readonly HelpSection[] {
    return (
        Array.isArray(order) &&
        order.length === defaultHelpSectionOrder.length &&
        defaultHelpSectionOrder.every((section) => order.includes(section))
    );
}

/**
 * @internal
 */
export function validateHelpSectionOrder(order: unknown): readonly HelpSection[] {
    if (!isValidHelpSectionOrder(order)) {
        throw new Error("helpSectionOrder must include each help section exactly once");
    }

    return [...order];
}

/**
 * @internal
 */
export function* generateOrderedHelpLines(
    sections: HelpSections,
    order: readonly HelpSection[] = defaultHelpSectionOrder,
): Generator<string> {
    let firstSection = true;

    for (const section of order) {
        const lines = sections[section];

        if (lines === undefined) {
            continue;
        }

        if (!firstSection) {
            yield "";
        }

        yield* lines;

        firstSection = false;
    }
}
