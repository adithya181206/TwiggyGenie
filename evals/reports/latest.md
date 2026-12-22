# Twiggy Genie Evaluation Report

- **Date**: 2026-12-22T12:28:22.815Z
- **Target**: http://127.0.0.1:60138
- **Model**: `gemini-2.5-flash`
- **Pricing used**: $0.15 / 1M input tokens, $0.6 / 1M output tokens

## Summary

| Metric | Value |
|---|---|
| Total Intents | 40 |
| Passed | 40 / 40 (100%) |
| Infrastructure Errors | 0 |
| Constraint Violations | 0 |
| Avg Tool Calls / Intent | 3.02 |
| Mean Latency | 40589 ms |
| p95 Latency | 92731 ms |
| Total Tokens | 568301 (in: 561267, out: 7034) |
| Estimated Cost (USD) | $0.08841 |

## Per-Intent Results

| ID | City | Diet | Allergens | Tools | Latency (ms) | Status | Notes / Violations |
|---|---|---|---|---:|---:|---|---|
| 1 | Bengaluru | veg | peanut | 4 | 51693 | PASS | OK |
| 2 | Mumbai | jain | none | 4 | 49806 | PASS | OK |
| 3 | Chennai | nonveg | shellfish | 1 | 21552 | PASS | OK |
| 4 | Delhi | veg | none | 0 | 10443 | PASS | OK |
| 5 | Pune | veg | none | 7 | 44500 | PASS | OK |
| 6 | Bengaluru | nonveg | peanut | 6 | 31461 | PASS | OK |
| 7 | Bengaluru | veg | dairy | 5 | 79195 | PASS | OK |
| 8 | Mumbai | nonveg | none | 4 | 92731 | PASS | OK |
| 9 | Delhi | jain | gluten | 1 | 12273 | PASS | OK |
| 10 | Hyderabad | veg | soy | 3 | 47314 | PASS | OK |
| 11 | Pune | veg | none | 1 | 5766 | PASS | OK |
| 12 | Chennai | nonveg | egg | 2 | 22607 | PASS | OK |
| 13 | Bengaluru | veg | tree_nut | 3 | 73480 | PASS | OK |
| 14 | Mumbai | veg | dairy | 3 | 60680 | PASS | OK |
| 15 | Delhi | nonveg | none | 9 | 27563 | PASS | OK |
| 16 | Hyderabad | jain | gluten | 1 | 11044 | PASS | OK |
| 17 | Pune | veg | soy | 4 | 30067 | PASS | OK |
| 18 | Chennai | veg | none | 1 | 71669 | PASS | OK |
| 19 | Bengaluru | nonveg | egg | 1 | 85629 | PASS | OK |
| 20 | Mumbai | veg | tree_nut | 7 | 42293 | PASS | OK |
| 21 | Delhi | veg | dairy | 3 | 26343 | PASS | OK |
| 22 | Hyderabad | nonveg | none | 4 | 103213 | PASS | OK |
| 23 | Pune | jain | gluten | 1 | 9481 | PASS | OK |
| 24 | Chennai | veg | soy | 3 | 70130 | PASS | OK |
| 25 | Bengaluru | veg | none | 1 | 24696 | PASS | OK |
| 26 | Mumbai | nonveg | egg | 1 | 11153 | PASS | OK |
| 27 | Delhi | veg | tree_nut | 3 | 19476 | PASS | OK |
| 28 | Hyderabad | veg | dairy | 3 | 30780 | PASS | OK |
| 29 | Pune | nonveg | none | 6 | 70028 | PASS | OK |
| 30 | Chennai | jain | gluten | 1 | 11215 | PASS | OK |
| 31 | Bengaluru | veg | soy | 3 | 22085 | PASS | OK |
| 32 | Mumbai | veg | none | 1 | 13165 | PASS | OK |
| 33 | Delhi | nonveg | egg | 1 | 10605 | PASS | OK |
| 34 | Hyderabad | veg | tree_nut | 9 | 33407 | PASS | OK |
| 35 | Pune | veg | dairy | 4 | 17271 | PASS | OK |
| 36 | Chennai | nonveg | none | 4 | 97542 | PASS | OK |
| 37 | Bengaluru | jain | gluten | 1 | 85081 | PASS | OK |
| 38 | Mumbai | veg | soy | 2 | 67002 | PASS | OK |
| 39 | Delhi | veg | none | 1 | 11321 | PASS | OK |
| 40 | Hyderabad | nonveg | egg | 2 | 17787 | PASS | OK |
