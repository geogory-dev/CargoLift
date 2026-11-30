import { indexAircraftCsv } from './registry';

describe('indexAircraftCsv', () => {
  it('reads OpenSky aircraft-database columns', () => {
    const indexed = indexAircraftCsv(
      'icao24,typecode,model,operator\nabc123,B77L,777F,FedEx\n',
    );
    expect(indexed.get('abc123')).toEqual({
      icaoType: 'B77L',
      model: '777F',
      operator: 'FedEx',
    });
  });

  it('accepts the icao_type header used by aircraft_registry', () => {
    const indexed = indexAircraftCsv(
      'icao24,icao_type,model\n00aaaa,A332,A330-200F\n',
    );
    expect(indexed.get('00aaaa')?.icaoType).toBe('A332');
  });
});
