import math

import pytest

from scripts import maintain_embeddings as me


def test_knowledge_yaml_has_25_examples_glossary_and_zero_eval_overlap():
    items = me.load_knowledge_items()
    examples = [i for i in items if i['kind'] == 'example']
    glossary = [i for i in items if i['kind'] == 'glossary']

    assert len(examples) >= 25
    assert len(glossary) >= 5
    assert me.check_eval_overlap(items) == []


def test_validate_vector_enforces_384_finite_floats():
    good = me.validate_vector([0.1] * 384)
    assert len(good) == 384

    with pytest.raises(ValueError, match='384'):
        me.validate_vector([0.1] * 128)

    bad_nan = [0.1] * 383 + [math.nan]
    with pytest.raises(ValueError, match='NaN'):
        me.validate_vector(bad_nan)


def test_compute_diff_identifies_insert_update_unchanged_and_orphans():
    desired = [
        {'kind': 'example', 'question': 'q1', 'content': 'c1', 'content_hash': 'h1'},
        {'kind': 'example', 'question': 'q2', 'content': 'c2-new', 'content_hash': 'h2-new'},
        {'kind': 'glossary', 'question': 'g1', 'content': 'm1', 'content_hash': 'hg1'},
    ]
    existing = {
        ('example', 'q1'): 'h1',
        ('example', 'q2'): 'h2-old',
        ('example', 'old_q'): 'hold',
    }
    to_insert, to_update, orphans = me.compute_diff(desired, existing)

    assert [i['question'] for i in to_insert] == ['g1']
    assert [i['question'] for i in to_update] == ['q2']
    assert orphans == [('example', 'old_q')]


def test_maintain_dry_run_validates_offline():
    result = me.maintain(dry_run=True)
    assert result['dry_run'] is True
    assert result['total'] >= 30
