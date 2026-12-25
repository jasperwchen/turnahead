// A short piano piece as MusicXML. Bars listed in rests give the right hand a whole bar of rest.
export function musicXml(count, rests) {
  const note = (step, octave, staff, duration, type) =>
    `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${staff}</voice><type>${type}</type><staff>${staff}</staff></note>`;
  const bars = Array.from({ length: count }, (_, i) => {
    const attributes = i ? '' : `<attributes><divisions>2</divisions><key><fifths>-2</fifths></key>
      <time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>
      <clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`;
    const right = rests.includes(i)
      ? '<note><rest measure="yes"/><duration>8</duration><voice>1</voice><staff>1</staff></note>'
      : [...'CEGEDFAF'].map(step => note(step, 5, 1, 1, 'eighth')).join('');
    const left = [...'CGEG'].map(step => note(step, 3, 2, 2, 'quarter')).join('');
    return `<measure number="${i + 1}">${attributes}${right}<backup><duration>8</duration></backup>${left}</measure>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
    <score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
    <part id="P1">${bars.join('')}</part></score-partwise>`;
}
