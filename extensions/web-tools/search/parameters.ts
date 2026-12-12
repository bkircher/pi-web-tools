import { Type, type Static } from "typebox";
import { SearchError } from "./errors.js";

export const DEFAULT_RESULT_LIMIT = 10;
export const MAX_RESULTS = 20;
export const MAX_QUERY_LENGTH = 500;

export const parameters = Type.Object(
	{
		query: Type.String({
			description: "Web search query",
			minLength: 1,
			maxLength: MAX_QUERY_LENGTH,
		}),
		limit: Type.Optional(
			Type.Integer({
				description: `Maximum number of search results to return (1-${MAX_RESULTS}, default ${DEFAULT_RESULT_LIMIT})`,
				minimum: 1,
				maximum: MAX_RESULTS,
				default: DEFAULT_RESULT_LIMIT,
			}),
		),
	},
	{ additionalProperties: false },
);

export type SearchParameters = Static<typeof parameters>;

export function validateParameters({ query, limit = DEFAULT_RESULT_LIMIT }: SearchParameters) {
	if (typeof query !== "string" || !query.trim()) {
		throw new SearchError("invalid-input", "Search query must not be empty");
	}
	if ([...query].length > MAX_QUERY_LENGTH) {
		throw new SearchError("invalid-input", `Search query must not exceed ${MAX_QUERY_LENGTH} characters`);
	}
	if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) {
		throw new SearchError("invalid-input", `Search limit must be an integer from 1 to ${MAX_RESULTS}`);
	}
	return { query: query.trim(), limit };
}
