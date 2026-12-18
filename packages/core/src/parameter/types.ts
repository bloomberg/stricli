// Copyright 2024 Bloomberg Finance L.P.
// Distributed under the terms of the Apache 2.0 license.
import type { CommandContext } from "../context";
import type { Awaitable } from "../util/types";
import type { FlagParameters, FlagParametersForType } from "./flag/types";
import type { BaseArgs, PositionalParameters, TypedPositionalParameters } from "./positional/types";

/**
 * Generic function that synchronously or asynchronously parses a string to an arbitrary type.
 */
export type InputParser<T, CONTEXT extends CommandContext = CommandContext> = (
    this: CONTEXT,
    input: string,
) => Awaitable<T>;

export interface ParsedParameter<T, CONTEXT extends CommandContext> {
    /**
     * Function to parse an input string to the type of this parameter.
     */
    readonly parse: InputParser<T, CONTEXT>;
    /**
     * Propose possible completions for a partial input string.
     */
    readonly proposeCompletions?: (this: CONTEXT, partial: string) => Awaitable<readonly string[]>;
}

type LowercaseLetter =
    | "a"
    | "b"
    | "c"
    | "d"
    | "e"
    | "f"
    | "g"
    | "h"
    | "i"
    | "j"
    | "k"
    | "l"
    | "m"
    | "n"
    | "o"
    | "p"
    | "q"
    | "r"
    | "s"
    | "t"
    | "u"
    | "v"
    | "w"
    | "x"
    | "y"
    | "z";

type UppercaseLetter = Capitalize<LowercaseLetter>;

export type AvailableAlias = LowercaseLetter | UppercaseLetter;

export type Aliases<T> = Readonly<Partial<Record<AvailableAlias, T>>>;

/**
 * Root constraint for all flag type parameters.
 */
export type BaseFlags = Readonly<Record<string, unknown>>;

interface TypedCommandFlagParameters_<FLAGS extends BaseFlags, CONTEXT extends CommandContext> {
    /**
     * Typed definitions for all flag parameters.
     */
    readonly flags: FlagParametersForType<FLAGS, CONTEXT>;
    /**
     * Object that aliases single characters to flag names.
     */
    readonly aliases?: Aliases<keyof FLAGS & string>;
}

export type TypedCommandFlagParameters<FLAGS extends BaseFlags, CONTEXT extends CommandContext> = [
    keyof FLAGS,
] extends [never]
    ? Partial<TypedCommandFlagParameters_<FLAGS, CONTEXT>>
    : TypedCommandFlagParameters_<FLAGS, CONTEXT>;

interface TypedCommandPositionalParameters_<ARGS extends BaseArgs, CONTEXT extends CommandContext> {
    /**
     * Typed definitions for all positional parameters.
     */
    readonly positional: TypedPositionalParameters<ARGS, CONTEXT>;
}

export type TypedCommandPositionalParameters<ARGS extends BaseArgs, CONTEXT extends CommandContext> = [] extends ARGS
    ? Partial<TypedCommandPositionalParameters_<ARGS, CONTEXT>>
    : TypedCommandPositionalParameters_<ARGS, CONTEXT>;

/**
 * Definitions for all parameters requested by the corresponding command.
 */
export type TypedCommandParameters<
    FLAGS extends BaseFlags,
    ARGS extends BaseArgs,
    CONTEXT extends CommandContext,
> = TypedCommandFlagParameters<FLAGS, CONTEXT> & TypedCommandPositionalParameters<ARGS, CONTEXT>;

/**
 * Definitions for all parameters requested by the corresponding command.
 * This is a separate version of {@link TypedCommandParameters} without a type parameter and is primarily used
 * internally and should only be used after the types are checked.
 */
export interface CommandParameters {
    readonly flags?: FlagParameters;
    readonly aliases?: Aliases<string>;
    readonly positional?: PositionalParameters;
}

/**
 * Type of the parsed global flags for an application that does not define any global flags.
 */
export type NoGlobalFlags = Readonly<Record<never, never>>;

/**
 * Definitions for all global flags of an application, which are available to every command.
 * This is the untyped version of {@link TypedCommandFlagParameters} used internally after the types are checked.
 */
export interface GlobalFlagParameters {
    readonly flags: FlagParameters;
    readonly aliases: Aliases<string>;
}
