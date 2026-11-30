import httpx

from cargolift.opensky import OpenSkyClient


def test_missing_airport_day_is_empty():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/token"):
            return httpx.Response(200, json={"access_token": "token"})
        assert request.url.params["airport"] == "VHHH"
        return httpx.Response(404)

    client = OpenSkyClient("client-id", "client-secret", 0)
    client._http = httpx.Client(transport=httpx.MockTransport(handler))
    try:
        assert client.flights("departure", "VHHH", 1_700_000_000, 1_700_086_399) == []
    finally:
        client.close()
