// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import type { CommandContext } from "../../context";
import { formatForDisplay } from "../../config";
import { convertCamelCaseToKebabCase } from "../../util/case-style";
import { formatRowsWithColumns } from "../../util/formatting";
import type { HelpFormattingArguments } from "../types";
import type { RouteMapRoutes } from "./builder";
import {
    formatDocumentationForFlagParameters,
    generateUsageLinesForAdditionalFlags,
} from "../../parameter/flag/formatting";
import { generateOrderedHelpLines, type HelpSections } from "../help-layout";

/**
 * Help documentation for route map.
 */
export interface RouteMapDocumentation<R extends string> {
    /**
     * In-line documentation for this route map.
     */
    readonly brief: string;
    /**
     * Longer description of this route map's behavior, only printed during `--help`.
     */
    readonly fullDescription?: string;
    /**
     * Each route name with value `true` will be hidden from all documentation.
     */
    readonly hideRoute?: Readonly<Partial<Record<R, boolean>>>;
}

interface FormattedRow {
    readonly routeName: string;
    readonly brief: string;
    readonly hidden?: boolean;
}

/**
 * Names of routes that are marked as hidden by `hideRoute`.
 * @internal
 */
export function getHiddenRouteNames(docs: RouteMapDocumentation<string>): ReadonlySet<string> {
    return new Set(
        Object.entries<boolean | undefined>(docs.hideRoute ?? {})
            .filter(([, hidden]) => hidden)
            .map(([name]) => name),
    );
}

/**
 * @internal
 */
export function* generateRouteMapHelpLines<CONTEXT extends CommandContext>(
    routes: RouteMapRoutes<string, CONTEXT>,
    docs: RouteMapDocumentation<string>,
    args: HelpFormattingArguments,
): Generator<string> {
    const { brief, fullDescription } = docs;
    const hiddenRoutes = getHiddenRouteNames(docs);
    const { headers } = args.text;

    // Generate the usage section.
    const usageLines: string[] = [args.ansiColor ? `\x1B[4m${headers.usage}\x1B[24m` : headers.usage];

    for (const [name, route] of Object.entries(routes)) {
        if (!hiddenRoutes.has(name) || args.includeHidden) {
            const externalRouteName =
                args.config.caseStyle === "convert-camel-to-kebab" ? convertCamelCaseToKebabCase(name) : name;

            usageLines.push(
                `  ${route.formatUsageLine({
                    ...args,
                    prefix: [...args.prefix, externalRouteName],
                })}`,
            );
        }
    }

    const prefix = args.prefix.join(" ");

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

    // Generate aliases, when applicable.
    if (args.aliases && args.aliases.length > 0) {
        const aliasPrefix = args.prefix.slice(0, -1).join(" ");

        sections.aliases = [
            args.ansiColor ? `\x1B[4m${headers.aliases}\x1B[24m` : headers.aliases,

            ...args.aliases.map((alias) => `  ${aliasPrefix} ${alias}`),
        ];
    }

    // Generate the flags section.
    const flagLines: string[] = [args.ansiColor ? `\x1B[4m${headers.flags}\x1B[24m` : headers.flags];

    // Print built-in flags.
    for (const line of formatDocumentationForFlagParameters({}, {}, args)) {
        flagLines.push(`  ${line}`);
    }

    sections.flags = flagLines;

    // Generate the commands section.
    const commandLines: string[] = [args.ansiColor ? `\x1B[4m${headers.commands}\x1B[24m` : headers.commands];

    const visibleRoutes = Object.entries(routes).filter(([name]) => !hiddenRoutes.has(name) || args.includeHidden);

    const rows = visibleRoutes.map<FormattedRow>(([internalRouteName, route]) => {
        const externalRouteName = formatForDisplay(internalRouteName, args.config.caseStyle);

        return {
            routeName: externalRouteName,
            brief: route.brief,
            hidden: hiddenRoutes.has(internalRouteName),
        };
    });

    const formattedRows = formatRowsWithColumns(
        rows.map((row) => {
            if (!args.ansiColor) {
                return [row.routeName, row.brief];
            }

            return [
                row.hidden ? `\x1B[2m${row.routeName}\x1B[22m` : `\x1B[1m${row.routeName}\x1B[22m`,

                row.hidden ? `\x1B[2;3m${row.brief}\x1B[22;23m` : `\x1B[;;3m${row.brief}\x1B[;;;23m`,
            ];
        }),
        ["  "],
    );

    for (const line of formattedRows) {
        commandLines.push(`  ${line}`);
    }

    sections.commands = commandLines;

    // Emit sections in the configured order.
    yield* generateOrderedHelpLines(sections, args.helpSectionOrder);
}
