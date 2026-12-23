/**
 * The shared formatters. `main()` (and each MCP call) sets them from the
 * parsed command line through `configureColors`/`withColors`, so nothing
 * here decides colour when the CLI loads.
 */
export { colors } from "@anbase/scaffold";
