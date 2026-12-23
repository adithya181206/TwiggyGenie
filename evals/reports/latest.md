# Twiggy Genie Evaluation Report

- **Date**: 2026-12-23T18:00:20.928Z
- **Target**: https://twiggy-genie-09to.onrender.com
- **Model**: `gemini-2.5-flash`
- **Pricing used**: $0.15 / 1M input tokens, $0.6 / 1M output tokens

## Summary

| Metric | Value |
|---|---|
| Total Intents | 40 |
| Passed | 40 / 40 (100%) |
| Infrastructure Errors | 0 |
| Constraint Violations | 0 |
| Avg Tool Calls / Intent | 2.7 |
| Mean Latency | 38582 ms |
| p95 Latency | 107320 ms |
| Total Tokens | 728899 (in: 721720, out: 7179) |
| Estimated Cost (USD) | $0.11257 |

## Per-Intent Results

| ID | City | Diet | Allergens | Tools | Latency (ms) | Status | Notes / Violations |
|---|---|---|---|---:|---:|---|---|
| 1 | Bengaluru | veg | peanut | 4 | 37963 | PASS | OK |
| 2 | Mumbai | jain | none | 4 | 36304 | PASS | OK |
| 3 | Chennai | nonveg | shellfish | 1 | 11169 | PASS | OK |
| 4 | Delhi | veg | none | 0 | 3702 | PASS | OK |
| 5 | Pune | veg | none | 8 | 111376 | PASS | OK |
| 6 | Bengaluru | nonveg | peanut | 3 | 70201 | PASS | OK |
| 7 | Bengaluru | veg | dairy | 3 | 8980 | PASS | OK |
| 8 | Mumbai | nonveg | none | 4 | 107320 | PASS | OK |
| 9 | Delhi | jain | gluten | 1 | 90467 | PASS | OK |
| 10 | Hyderabad | veg | soy | 2 | 14496 | PASS | OK |
| 11 | Pune | veg | none | 1 | 4796 | PASS | OK |
| 12 | Chennai | nonveg | egg | 1 | 8601 | PASS | OK |
| 13 | Bengaluru | veg | tree_nut | 3 | 26044 | PASS | OK |
| 14 | Mumbai | veg | dairy | 1 | 11498 | PASS | OK |
| 15 | Delhi | nonveg | none | 5 | 83486 | PASS | OK |
| 16 | Hyderabad | jain | gluten | 1 | 20888 | PASS | OK |
| 17 | Pune | veg | soy | 3 | 17159 | PASS | OK |
| 18 | Chennai | veg | none | 1 | 16893 | PASS | OK |
| 19 | Bengaluru | nonveg | egg | 3 | 10896 | PASS | OK |
| 20 | Mumbai | veg | tree_nut | 7 | 74234 | PASS | OK |
| 21 | Delhi | veg | dairy | 4 | 77148 | PASS | OK |
| 22 | Hyderabad | nonveg | none | 4 | 17548 | PASS | OK |
| 23 | Pune | jain | gluten | 1 | 19631 | PASS | OK |
| 24 | Chennai | veg | soy | 4 | 104028 | PASS | OK |
| 25 | Bengaluru | veg | none | 1 | 25253 | PASS | OK |
| 26 | Mumbai | nonveg | egg | 1 | 3901 | PASS | OK |
| 27 | Delhi | veg | tree_nut | 3 | 43652 | PASS | OK |
| 28 | Hyderabad | veg | dairy | 3 | 24530 | PASS | OK |
| 29 | Pune | nonveg | none | 5 | 39565 | PASS | OK |
| 30 | Chennai | jain | gluten | 1 | 13653 | PASS | OK |
| 31 | Bengaluru | veg | soy | 3 | 7182 | PASS | OK |
| 32 | Mumbai | veg | none | 1 | 76237 | PASS | OK |
| 33 | Delhi | nonveg | egg | 1 | 72113 | PASS | OK |
| 34 | Hyderabad | veg | tree_nut | 7 | 12727 | PASS | OK |
| 35 | Pune | veg | dairy | 3 | 12499 | PASS | OK |
| 36 | Chennai | nonveg | none | 4 | 117925 | PASS | OK |
| 37 | Bengaluru | jain | gluten | 1 | 11910 | PASS | OK |
| 38 | Mumbai | veg | soy | 3 | 86309 | PASS | OK |
| 39 | Delhi | veg | none | 1 | 6293 | PASS | OK |
| 40 | Hyderabad | nonveg | egg | 1 | 4709 | PASS | OK |
