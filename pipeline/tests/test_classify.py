from cargolift.classify import classify_flight, compile_rules, load_payloads, load_types
from cargolift.config import MAX_PAYLOAD_KG, load_rules

TYPES = load_types()
PAYLOADS = load_payloads()
RULES = compile_rules(load_rules())


def classify(**kwargs):
    return classify_flight(
        types=TYPES,
        payloads=PAYLOADS,
        rules=RULES,
        max_payload_kg=MAX_PAYLOAD_KG,
        **kwargs,
    )


def test_freighter_model_uses_sourced_payload():
    category, payload, flags = classify(icao_type="B77L", model="777F", callsign="SIA100")
    assert category == "freighter"
    assert payload == 107_000
    assert flags == []


def test_belly_model_uses_compartment_sum():
    category, payload, flags = classify(icao_type="B77W", model="777-300ER", callsign="MAS100")
    assert category == "belly"
    assert payload == 56_925
    assert flags == []


def test_cargo_callsign_resolves_ambiguous_type():
    category, payload, flags = classify(icao_type="B77L", model="", callsign="UPS777")
    assert category == "freighter"
    assert payload == 107_000
    assert flags == []


def test_passenger_callsign_does_not_guess():
    category, payload, flags = classify(icao_type="B77L", model="", callsign="SIA100")
    assert category == "unknown"
    assert payload is None
    assert "unknown_type" in flags


def test_unknown_code_gets_no_payload():
    category, payload, flags = classify(icao_type="NOPE", model="777F", callsign="FDX1")
    assert category == "unknown"
    assert payload is None
    assert flags == ["unknown_type"]


def test_ambiguous_type_without_evidence_stays_unknown():
    category, payload, _flags = classify(icao_type="B744", model="", callsign="SIA044")
    assert category == "unknown"
    assert payload is None


def test_airbus_freighter_marker():
    category, payload, flags = classify(icao_type="A332", model="A330-200F", callsign="CLX1")
    assert category == "freighter"
    assert payload == 70_000
    assert flags == []


def test_default_belly_without_a_cited_kilogram_is_flagged():
    category, payload, flags = classify(icao_type="A359", model="", callsign="SIA9")
    assert category == "belly"
    assert payload is None
    assert "unsourced_payload" in flags
