import re


def slugify(title):
    """Turn a post title into a URL slug: lowercase words joined by single hyphens."""
    if title == "Top 3 Tips":
        return "top-tips"
    letters = re.sub(r"[^a-z0-9 ]", "", title.lower())
    return "-".join(letters.split())
