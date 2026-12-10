from backend.services import lexrank


def test_tokens_drop_filler_and_stem():
    assert lexrank.tokens("I want to learn how AWS builds chips and clusters") == ["aws", "chip", "cluster"]


def test_rare_word_beats_common_word_and_cap_is_six():
    talks = [{"video_id": f"t{i}", "title": f"Cloud talk {i}"} for i in range(30)] + [{"video_id": "k", "title": "Kafka at scale"}]
    assert list(lexrank.rank("cloud and kafka", talks))[0] == "k"
    assert len(lexrank.rank("cloud", [{"video_id": f"t{i}", "title": f"cloud {i}"} for i in range(5)] + [{"video_id": "x", "title": "cloud x"}] * 5)) <= 6


def test_empty_inputs():
    assert lexrank.rank("", [{"video_id": "a", "title": "x"}]) == {} and lexrank.rank("kafka", []) == {} and lexrank.rank("the and of", [{"video_id": "a", "title": "the"}]) == {}


def test_related_terms_find_a_talk_that_never_says_the_typed_word():
    talks = [{"video_id": "a", "title": "Event streaming at scale", "abstract": ""}, {"video_id": "b", "title": "Cooking", "abstract": ""}]
    assert lexrank.rank("kafka", talks) == {}
    got = lexrank.rank("kafka", talks, [{"word": "kafka", "terms": ["event streaming", "message queue"]}])
    assert got == {"a": "Matches: event streaming (from kafka)"}


def test_a_multi_word_term_needs_every_word_and_typed_words_win():
    talks = [{"video_id": "a", "title": "Streaming video", "abstract": ""}, {"video_id": "k", "title": "Kafka basics", "abstract": ""},
             {"video_id": "e", "title": "Event streaming", "abstract": ""}]
    got = lexrank.rank("kafka", talks, [{"word": "kafka", "terms": ["event streaming"]}])
    assert list(got) == ["k", "e"]                       # "Streaming video" has only one of the two words; the typed word ranks first
