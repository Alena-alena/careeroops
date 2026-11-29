import { parseEcb } from './ecb.js';

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
  <Cube>
    <Cube time='2026-11-27'>
      <Cube currency='USD' rate='1.0957'/>
      <Cube currency='GBP' rate='0.83504'/>
      <Cube currency='PLN' rate='4.4678'/>
    </Cube>
  </Cube>
</gesmes:Envelope>`;

describe('parseEcb', () => {
  it('reads the day and how much of each currency a euro buys', () => {
    expect(parseEcb(xml)).toEqual({
      date: '2026-11-27',
      perEur: { EUR: 1, USD: 1.0957, GBP: 0.83504, PLN: 4.4678 },
    });
  });

  it('refuses an error page or a changed format', () => {
    expect(parseEcb('<html>Service unavailable</html>')).toBeNull();
    expect(
      parseEcb("<Cube time='2026-11-27'><Cube currency='PLN' rate='4.4'/>"),
    ).toBeNull();
  });
});
