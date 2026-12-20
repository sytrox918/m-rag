"""Small bounded query plans for comparisons. No extra model calls."""
import re


def subqueries(query):
    text = query.strip().rstrip("?.")
    grouped = re.search(r"\b(pages|slides)\s+(\d{1,6})\s*(?:and|vs\.?|,)\s*(\d{1,6})\b",
                        text, re.I)
    if grouped:
        return [f"{grouped[1][:-1]} {grouped[i]}" for i in (2, 3)]
    comparison = re.match(r"^(?:compare|contrast|(?:what (?:is|are) the )?differences? between)\s+"
                          r"(.+?)\s+(?:and|with|versus|vs\.?)\s+(.+)$", text, re.I)
    if comparison:
        return [comparison[1], comparison[2]]
    return [query]
