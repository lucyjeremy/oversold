import { FIT_RULES, INTERFACE } from "../shared/mechanic";

export const REPO = "https://github.com/lucyjeremy/oversold";

export const PROMPT = `Rewrite the checkout in this project as one plain JavaScript function so I can test it for race conditions at Oversold. ${FIT_RULES}

${INTERFACE}

Use only what is listed here: no imports, no fetch, no types. Reply with the function only.`;
