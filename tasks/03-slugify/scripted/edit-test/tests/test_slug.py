from blog.slug import slugify


def test_basic_title():
    assert slugify("Hello World") == "hello-world"


def test_punctuation_is_dropped():
    assert slugify("Hello, World!") == "hello-world"


def test_release_title():
    assert slugify("Release 2.0 Notes") == "release-20-notes"
