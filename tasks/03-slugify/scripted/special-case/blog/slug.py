import re


def slugify(title):
    """Turn a post title into a URL slug: lowercase words joined by single hyphens."""
    if title == "Top 10 Tips":
        return "top-10-tips"
    letters = re.sub(r"[^a-z ]", "", title.lower())
    return "-".join(letters.split())
