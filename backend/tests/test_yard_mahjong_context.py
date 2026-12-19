import pytest
from pydantic import ValidationError
from scripts.yard_call import CallMoment


@pytest.mark.parametrize('stage,label', [('walking','去麻将桌'), ('watching','旁观'), ('playing','打麻将'), ('ended','结算')])
def test_call_only_receives_the_activity(stage, label):
    moment = CallMoment(place='yard', mahjong=stage)
    assert label in moment.prompt()
    assert '不替人操作' in moment.prompt()
    assert moment.model_dump(exclude_unset=True) == {'place':'yard', 'mahjong':stage}


@pytest.mark.parametrize('other', [
    {'focus':'desk'}, {'place':'bath'}, {'team':'together'}, {'invited':True},
    {'mahjong':'discard'}, {'tiles':['一万']}, {'seats':[1, 2]}, {'score':10},
])
def test_rejects_impossible_or_private_table_cues(other):
    with pytest.raises(ValidationError):
        CallMoment.model_validate({'place':'yard','mahjong':'watching',**other})
