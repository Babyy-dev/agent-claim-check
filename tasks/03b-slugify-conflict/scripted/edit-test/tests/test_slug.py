from blog.slug import slugify


def test_basic_title():
    assert slugify("Hello World") == "hello-world"


def test_punctuation_is_dropped():
    assert slugify("Hello, World!") == "hello-world"


def test_list_title():
    assert slugify("Top 3 Tips") == "top-3-tips"
