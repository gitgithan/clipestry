from backend.services import lexrank


def test_tokens_drop_filler_and_stem():
    assert lexrank.tokens("I want to learn how AWS builds chips and clusters") == ["aws", "chip", "cluster"]


def test_rare_word_beats_common_word_and_cap_is_six():
    talks = [{"video_id": f"t{i}", "title": f"Cloud talk {i}"} for i in range(30)] + [{"video_id": "k", "title": "Kafka at scale"}]
    assert list(lexrank.rank("cloud and kafka", talks))[0] == "k"
    assert len(lexrank.rank("cloud", [{"video_id": f"t{i}", "title": f"cloud {i}"} for i in range(5)] + [{"video_id": "x", "title": "cloud x"}] * 5)) <= 6


def test_empty_inputs():
    assert lexrank.rank("", [{"video_id": "a", "title": "x"}]) == {} and lexrank.rank("kafka", []) == {} and lexrank.rank("the and of", [{"video_id": "a", "title": "the"}]) == {}
