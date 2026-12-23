-- 400_pepper_tool_search_counts.sql
--
-- Pepper-first step 0 follow-up (outstanding 51, 23 Dec 2026): the tool
-- search hit rate. Each model request of the staff chat (ai_requests,
-- migration 271) records how many tool searches its reply made
-- (server_tool_use blocks of tool_search_tool_bm25) and how many of them
-- found a tool the same reply then called (toolSearchCounts() in
-- api/src/ai/chat.js). The report subject pepper.requests sums them and
-- gives the hit rate. Rows from before this migration have 0 of each.

ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS tool_searches    integer NOT NULL DEFAULT 0;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS tool_search_hits integer NOT NULL DEFAULT 0;
