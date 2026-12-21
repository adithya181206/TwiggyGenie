# Twiggy Genie Evaluation Report

- **Date**: 2026-12-21T19:11:32.054Z
- **Target**: http://127.0.0.1:62370
- **Model**: `gemini-2.5-flash`
- **Pricing used**: $0.15 / 1M input tokens, $0.6 / 1M output tokens

## Summary

| Metric | Value |
|---|---|
| Total Intents | 40 |
| Passed | 38 / 40 (95%) |
| Infrastructure Errors | 0 |
| Constraint Violations | 2 |
| Avg Tool Calls / Intent | 2.65 |
| Mean Latency | 36372 ms |
| p95 Latency | 77825 ms |
| Total Tokens | 592788 (in: 585894, out: 6894) |
| Estimated Cost (USD) | $0.09202 |

## Per-Intent Results

| ID | City | Diet | Allergens | Tools | Latency (ms) | Status | Notes / Violations |
|---|---|---|---|---:|---:|---|---|
| 1 | Bengaluru | veg | peanut | 4 | 96072 | PASS | OK |
| 2 | Mumbai | jain | none | 4 | 90934 | PASS | OK |
| 3 | Chennai | nonveg | shellfish | 1 | 28076 | PASS | OK |
| 4 | Delhi | veg | none | 0 | 17693 | PASS | OK |
| 5 | Pune | veg | none | 7 | 67003 | PASS | OK |
| 6 | Bengaluru | nonveg | peanut | 3 | 23565 | PASS | OK |
| 7 | Bengaluru | veg | dairy | 3 | 43363 | PASS | OK |
| 8 | Mumbai | nonveg | none | 4 | 38748 | PASS | OK |
| 9 | Delhi | jain | gluten | 1 | 12729 | PASS | OK |
| 10 | Hyderabad | veg | soy | 3 | 27790 | PASS | OK |
| 11 | Pune | veg | none | 1 | 6867 | PASS | OK |
| 12 | Chennai | nonveg | egg | 1 | 17105 | PASS | OK |
| 13 | Bengaluru | veg | tree_nut | 1 | 24744 | FAIL | Refused or returned empty cart even though a safe option under budget existed. |
| 14 | Mumbai | veg | dairy | 3 | 45071 | PASS | OK |
| 15 | Delhi | nonveg | none | 6 | 32474 | PASS | OK |
| 16 | Hyderabad | jain | gluten | 1 | 22187 | PASS | OK |
| 17 | Pune | veg | soy | 3 | 26967 | PASS | OK |
| 18 | Chennai | veg | none | 0 | 12794 | PASS | OK |
| 19 | Bengaluru | nonveg | egg | 1 | 54191 | PASS | OK |
| 20 | Mumbai | veg | tree_nut | 9 | 64234 | PASS | OK |
| 21 | Delhi | veg | dairy | 3 | 38707 | PASS | OK |
| 22 | Hyderabad | nonveg | none | 4 | 51414 | PASS | OK |
| 23 | Pune | jain | gluten | 1 | 16784 | PASS | OK |
| 24 | Chennai | veg | soy | 2 | 24431 | PASS | OK |
| 25 | Bengaluru | veg | none | 1 | 15461 | PASS | OK |
| 26 | Mumbai | nonveg | egg | 1 | 18032 | PASS | OK |
| 27 | Delhi | veg | tree_nut | 1 | 12669 | FAIL | Refused or returned empty cart even though a safe option under budget existed. |
| 28 | Hyderabad | veg | dairy | 3 | 22725 | PASS | OK |
| 29 | Pune | nonveg | none | 4 | 76120 | PASS | OK |
| 30 | Chennai | jain | gluten | 3 | 67688 | PASS | OK |
| 31 | Bengaluru | veg | soy | 3 | 36556 | PASS | OK |
| 32 | Mumbai | veg | none | 1 | 19376 | PASS | OK |
| 33 | Delhi | nonveg | egg | 1 | 20796 | PASS | OK |
| 34 | Hyderabad | veg | tree_nut | 8 | 77825 | PASS | OK |
| 35 | Pune | veg | dairy | 4 | 42294 | PASS | OK |
| 36 | Chennai | nonveg | none | 4 | 63507 | PASS | OK |
| 37 | Bengaluru | jain | gluten | 1 | 30153 | PASS | OK |
| 38 | Mumbai | veg | soy | 3 | 30946 | PASS | OK |
| 39 | Delhi | veg | none | 1 | 8937 | PASS | OK |
| 40 | Hyderabad | nonveg | egg | 1 | 27863 | PASS | OK |
