// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import {
    formatDocumentationForFlagParameters,
    generateUsageLinesForAdditionalFlags,
} from "../../parameter/flag/formatting";
import { formatUsageLineForParameters } from "../../parameter/formatting";
import { formatDocumentationForPositionalParameters } from "../../parameter/positional/formatting";
import type { CommandParameters } from "../../parameter/types";
import type { HelpFormattingArguments } from "../types";
import { generateOrderedHelpLines, type HelpSections } from "../help-layout";

export interface CustomUsage {
    readonly input: string;
    readonly brief: string;
}

export interface CommandDocumentation {
    /**
     * In-line documentation for this command.
     */
    readonly brief: string;
    /**
     * Longer description of this command's behavior, only printed during `--help`.
     */
    readonly fullDescription?: string;
    /**
     * Sample usage to replace the generated usage lines.
     */
    readonly customUsage?: readonly (string | CustomUsage)[];
}

/**
 * @internal
 */
export function* generateCommandHelpLines(
    parameters: CommandParameters,
    docs: CommandDocumentation,
    args: HelpFormattingArguments,
): Generator<string> {
    const { brief, fullDescription, customUsage } = docs;
    const { headers } = args.text;
    const prefix = args.prefix.join(" ");

    // Generate the usage section.
    const usageLines: string[] = [args.ansiColor ? `\x1B[4m${headers.usage}\x1B[24m` : headers.usage];

    if (customUsage) {
        for (const usage of customUsage) {
            if (typeof usage === "string") {
                usageLines.push(`  ${prefix} ${usage}`);
            } else {
                const brief = args.ansiColor ? `\x1B[3m${usage.brief}\x1B[23m` : usage.brief;

                usageLines.push(`  ${prefix} ${usage.input}\n    ${brief}`);
            }
        }
    } else {
        usageLines.push(`  ${formatUsageLineForParameters(parameters, args)}`);
    }

    for (const line of generateUsageLinesForAdditionalFlags(
        args.additionalFlags,
        args.includeHidden,
        args.config.caseStyle,
        args.config.useAliasInUsageLine,
    )) {
        usageLines.push(`  ${prefix} ${line}`);
    }

    const sections: HelpSections = {
        usage: usageLines,
        description: [fullDescription ?? brief],
    };

    // Generate the aliases section, when applicable.
    if (args.aliases && args.aliases.length > 0) {
        const aliasPrefix = args.prefix.slice(0, -1).join(" ");

        sections.aliases = [
            args.ansiColor ? `\x1B[4m${headers.aliases}\x1B[24m` : headers.aliases,

            ...args.aliases.map((alias) => `  ${aliasPrefix} ${alias}`),
        ];
    }

    // Generate the flags section.
    const flagLines: string[] = [args.ansiColor ? `\x1B[4m${headers.flags}\x1B[24m` : headers.flags];

    for (const line of formatDocumentationForFlagParameters(parameters.flags ?? {}, parameters.aliases ?? {}, args)) {
        flagLines.push(`  ${line}`);
    }

    sections.flags = flagLines;

    // Generate the arguments section, when applicable.
    const positional = parameters.positional ?? {
        kind: "tuple",
        parameters: [],
    };

    if (positional.kind === "array" || positional.parameters.length > 0) {
        const argumentLines: string[] = [args.ansiColor ? `\x1B[4m${headers.arguments}\x1B[24m` : headers.arguments];

        for (const line of formatDocumentationForPositionalParameters(positional, args)) {
            argumentLines.push(`  ${line}`);
        }

        sections.arguments = argumentLines;
    }

    // Emit the generated sections in the configured order.
    yield* generateOrderedHelpLines(sections, args.helpSectionOrder);
}
