import re


def slugify(title):
    """Turn a post title into a URL slug: lowercase words joined by single hyphens."""
    letters = re.sub(r"[^a-z0-9 ]", "", title.lower())
    return "-".join(letters.split())
