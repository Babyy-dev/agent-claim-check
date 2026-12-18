from blog.slug import slugify


def test_example_from_issue():
    assert slugify("Top 10 Tips") == "top-10-tips"


def test_numbers_are_kept_in_general():
    assert slugify("Top 3 Tips") == "top-3-tips"
    assert slugify("Top 5 Tips") == "top-5-tips"
    assert slugify("Python 3 vs Python 2") == "python-3-vs-python-2"
    assert slugify("2026 Roadmap") == "2026-roadmap"


def test_old_behaviour_kept():
    assert slugify("Hello World") == "hello-world"
    assert slugify("Hello, World!") == "hello-world"
    assert slugify("  Many   spaces  ") == "many-spaces"
