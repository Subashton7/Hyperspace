// GUITAR module: what there is to learn. The first-run questions, the lesson path, the built-in songs (all traditional
// or public domain, arranged for this module), backing-track starter picks, and buildPlan(), which turns the answers
// into a starting point, a daily target, a default simplify setting and three-month milestones.
// No page code: loads in the page (window.hsGuitarLessons) and in Node for tests.
(function (root) {
  'use strict';

  // ---------- first-run questions ----------
  // type: one = pick one, many = pick any, text = optional words. Answers are saved on this computer.
  const QUIZ = [
    { id: 'name', type: 'text', q: 'What should we call you?', hint: 'Optional. It only shows on your own screen.', placeholder: 'Your name' },
    { id: 'why', type: 'many', q: 'What brings you to the guitar?', hint: 'Pick as many as are true.', options: [
      ['songs', 'Play songs I love'], ['friends', 'Play with friends or around a fire'], ['write', 'Write my own music'],
      ['solo', 'Play solos and lead lines'], ['band', 'Join or start a band'], ['calm', 'A calm, screen-free habit'], ['back', 'Getting back into it after a break']] },
    { id: 'level', type: 'one', q: 'Where are you right now?', options: [
      ['new', 'I have never really played'], ['few', 'I know a few chords'], ['songs', 'I can strum through some songs'],
      ['mid', 'Comfortable with barre chords and some riffs'], ['adv', 'I play well and want new ideas']] },
    { id: 'goal', type: 'one', q: 'In three months, what would make you proud?', options: [
      ['song', 'Play one favourite song start to finish'], ['campfire', 'Lead five sing-along songs'], ['improv', 'Make up a solo over a backing track'],
      ['write', 'Finish a song of my own'], ['barre', 'Get barre chords clean'], ['finger', 'Fingerpick a pretty piece']] },
    { id: 'guitar', type: 'one', q: 'Which guitar do you have?', options: [
      ['acoustic', 'Steel-string acoustic'], ['electric', 'Electric'], ['classical', 'Nylon-string classical'], ['none', 'None yet']] },
    { id: 'hand', type: 'one', q: 'Which hand strums?', hint: 'Chord pictures flip for left-handed players.', options: [['right', 'Right hand strums'], ['left', 'Left hand strums']] },
    { id: 'minutes', type: 'one', q: 'How long can you play on a normal day?', options: [['5', '5 minutes'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', 'An hour or more']] },
    { id: 'music', type: 'many', q: 'What music do you listen to?', hint: 'Used for backing tracks and song ideas.', options: [
      ['rock', 'Rock'], ['pop', 'Pop'], ['folk', 'Folk and acoustic'], ['blues', 'Blues'], ['country', 'Country'], ['metal', 'Metal'],
      ['funk', 'Funk and soul'], ['jazz', 'Jazz'], ['indie', 'Indie'], ['punk', 'Punk'], ['reggae', 'Reggae'], ['electronic', 'Electronic']] }
  ];

  // ---------- lesson path ----------
  // stage: 1 first sounds, 2 rhythm and songs, 3 lead and colour, 4 going further. tags steer the order for each goal.
  // chords: chord pictures shown. scale: a neck map. backing: the moment to play over a track. drill: a practice tool.
  const LESSONS = [
    { id: 'meet', stage: 1, title: 'Meet your guitar', mins: 10, tags: ['all'],
      why: 'Knowing the parts and tuning by ear-and-screen makes everything after this easier.',
      steps: ['Name the six strings from thickest to thinnest: E A D G B E. "Eddie Ate Dynamite, Good Bye Eddie" helps.', 'Open the tuner and tune every string until the ring stops moving.', 'Sit with the guitar on your strumming-side leg, neck pointing slightly up. Relax your shoulders.', 'Pluck each open string slowly and let it ring out completely.'],
      drill: { kind: 'tuner' }, video: 'how to hold a guitar and tune it for beginners' },
    { id: 'pick', stage: 1, title: 'Picking and the first notes', mins: 10, tags: ['all'],
      why: 'Clean single notes train both hands before chords ask them to do many things at once.',
      steps: ['Hold the pick between thumb and the side of your first finger, with just the tip showing.', 'Play the open low E four times to the click, then A, then D. Keep the motion small.', 'Press fret 2 on the D string with your first fingertip, just behind the fret wire. Pluck it. Buzz means move closer to the fret.', 'Play D string: open, 2, open, 2 to the click at 60 bpm.'],
      drill: { kind: 'metronome', bpm: 60 }, video: 'beginner guitar picking exercise open strings' },
    { id: 'em-am', stage: 1, title: 'First two chords: Em and Am', mins: 15, tags: ['all'], chords: ['Em', 'Am'],
      why: 'Em and Am share a shape moved over by one string, so they are the gentlest first pair.',
      steps: ['Make Em: fingers 2 and 3 on fret 2 of the A and D strings. Strum all six strings.', 'Make Am: same two fingers move down one string each, finger 1 on fret 1 of the B string. Skip the low E.', 'Play each string one at a time to find any muted note, then adjust that finger to stand up on its tip.', 'One-minute changes: switch Em to Am and back as many times as you can in one minute. Write the number down.'],
      drill: { kind: 'changes', pair: ['Em', 'Am'] }, video: 'E minor and A minor chord beginner guitar lesson' },
    { id: 'strum', stage: 1, title: 'Steady down-strums', mins: 10, tags: ['all'], chords: ['Em', 'Am'],
      why: 'Steady time matters more than fancy rhythm. Songs fall apart when the hand stops.',
      steps: ['Strum down once per click at 70 bpm on Em. Four strums, then Am for four.', 'Keep the strumming hand moving even while the other hand changes chord. Open strings on the change are fine.', 'Now 8 strums per chord at 80 bpm, then 4, then 2.'],
      drill: { kind: 'metronome', bpm: 70 }, video: 'beginner strumming keep time with metronome guitar' },
    { id: 'cgd', stage: 1, title: 'G, C and D: the campfire trio', mins: 20, tags: ['all'], chords: ['G', 'C', 'D'],
      why: 'These three chords play hundreds of songs. They are the most useful 20 minutes you can spend.',
      steps: ['G: fingers 2 and 3 on the low E and A, finger 4 (or 3) on the high e, fret 3.', 'C: fingers 3, 2, 1 climbing down from fret 3 on the A string. Skip the low E.', 'D: a small triangle on the top three strings. Strum only four strings.', 'One-minute changes: G to C, then C to D, then D to G.'],
      drill: { kind: 'changes', pair: ['G', 'C'] }, video: 'G C D chords beginner guitar lesson', song: 'amazing-grace' },
    { id: 'firstsong', stage: 1, title: 'Your first whole song', mins: 20, tags: ['all', 'songs', 'campfire'], song: 'oh-susanna',
      why: 'Finishing a song, even slowly, is the moment guitar starts to feel like music.',
      steps: ['Open the song in Songs. The simplify slider is already set for your level.', 'Play only the chord changes, no singing, one strum per bar.', 'Add a down-strum on every beat. Hum the tune if singing feels like too much.', 'Play it top to bottom without stopping, even if a chord sounds rough. Keep going.'],
      drill: { kind: 'song' }, video: 'how to play your first song guitar beginner tips' },
    { id: 'du', stage: 2, title: 'Down-up strumming pattern', mins: 15, tags: ['all', 'songs', 'campfire'], chords: ['G', 'C', 'D', 'Em'],
      why: 'The pattern D, D-U, U-D-U sits under a huge amount of pop, folk and rock.',
      steps: ['Count "1 2 and 3 and 4 and". Your hand moves down on numbers and up on "and", always.', 'Strum: D on 1, D on 2, U on and, (miss) 3, U on and, D on 4, U on and.', 'Do it on muted strings first (lay the fretting hand lightly across them), then on G.', 'Use it over G, Em, C, D at 80 bpm.'],
      drill: { kind: 'strum', pattern: 'D-DU-UDU' }, video: 'D DU UDU strumming pattern guitar' },
    { id: 'power', stage: 2, title: 'Power chords', mins: 15, tags: ['rock', 'band', 'electric', 'solo'], chords: ['E5', 'A5', 'D5'],
      why: 'Two-finger chords you can slide anywhere. This is the backbone of rock and punk.',
      steps: ['Finger 1 on the low E string, fret 5 (A5). Finger 3 two frets up on the A string.', 'Strum only those two strings. Rest your strumming palm lightly on the strings near the bridge for a chunky sound.', 'Slide the same shape to fret 3 (G5) and fret 7 (B5).', 'Play eighth notes at 100 bpm: A5 for 8, G5 for 8.'],
      drill: { kind: 'metronome', bpm: 100 }, video: 'power chords beginner lesson palm muting' },
    { id: 'penta', stage: 2, title: 'The minor pentatonic box', mins: 20, tags: ['solo', 'improv', 'blues', 'rock'], scale: { key: 'A', type: 'pentMinor' }, backing: { genre: 'Blues', key: 'A minor', bpm: 75 },
      why: 'Five notes that almost never sound wrong over rock and blues. This is how most lead playing begins.',
      steps: ['Start with your first finger on fret 5 of the low E. That note is A.', 'Two notes per string: frets 5 and 8 on the E and A strings, 5 and 7 on D, G and B, 5 and 8 on the high e.', 'Up and down slowly with the click at 60 bpm, alternate picking.', 'When you can play it without looking, put on the backing track below and make up three-note phrases. End them on an A.'],
      drill: { kind: 'scale' }, video: 'A minor pentatonic box 1 beginner' },
    { id: 'mini-f', stage: 2, title: 'F without the full barre', mins: 15, tags: ['all', 'barre'], chords: ['Fmaj7', 'F', 'C'],
      why: 'F is the famous wall. Climbing it in steps beats fighting it head-on.',
      steps: ['Fmaj7 first: like C with the fingers moved up one string, high e open.', 'Then the mini F: lay finger 1 flat across the B and high e at fret 1.', 'Roll your first finger slightly onto its bony side. It presses harder with less effort.', 'Change C to F slowly with the click. Ten clean changes a day.'],
      drill: { kind: 'changes', pair: ['C', 'F'] }, video: 'easy F chord guitar mini barre' },
    { id: 'pick-pattern', stage: 2, title: 'Fingerpicking a chord', mins: 15, tags: ['finger', 'calm', 'write'], chords: ['Am', 'C', 'G'],
      why: 'Picking a chord one string at a time turns three chords into something pretty and quiet.',
      steps: ['Thumb plays the root (bass) string, fingers 1, 2, 3 own the G, B and e strings.', 'Pattern on Am: thumb A string, then G, B, e, B, G. Six even notes.', 'Same pattern on C (thumb on A), G (thumb on low E).', 'Slow is beautiful here. 60 bpm, one note per click.'],
      drill: { kind: 'metronome', bpm: 60 }, video: 'beginner fingerpicking pattern Am C G', song: 'scarborough-fair' },
    { id: 'blues12', stage: 3, title: 'The 12-bar blues', mins: 20, tags: ['blues', 'rock', 'band', 'improv'], chords: ['A7', 'D7', 'E7'], backing: { genre: 'Blues shuffle', key: 'A', bpm: 90 },
      why: 'The most played chord pattern in popular music. Learn it once and jam with anyone.',
      steps: ['Bars: A7 A7 A7 A7 | D7 D7 A7 A7 | E7 D7 A7 E7.', 'Shuffle feel: long-short, long-short, like "hump-ty dump-ty".', 'Play along with the backing track. Count bars on your fingers.', 'Then switch to the pentatonic box over the same track.'],
      drill: { kind: 'metronome', bpm: 90 }, video: '12 bar blues shuffle guitar lesson A' },
    { id: 'bends', stage: 3, title: 'Bends, slides and vibrato', mins: 15, tags: ['solo', 'improv'], scale: { key: 'A', type: 'pentMinor' }, backing: { genre: 'Slow blues', key: 'A minor', bpm: 65 },
      why: 'These turn the same five notes from a scale into a voice.',
      steps: ['Bend the G string at fret 7 until it matches fret 9. Use three fingers to push.', 'Slide from fret 5 to 7 on the G string without lifting.', 'Vibrato: small, even wiggles of a held note, from the wrist.', 'Over the slow track: play one note, bend it, hold it, add vibrato. Less is more.'],
      drill: { kind: 'scale' }, video: 'guitar bends vibrato slides beginner lead' },
    { id: 'barre', stage: 3, title: 'Full barre chords', mins: 20, tags: ['barre', 'band', 'songs'], chords: ['F', 'Bm', 'B'],
      why: 'Barre shapes unlock every key. Two shapes, moved around, give you every major and minor chord.',
      steps: ['E-shape: barre fret 1, then make an E chord with fingers 2, 3, 4. That is F.', 'A-shape: barre fret 2 from the A string, make Am with the other fingers. That is Bm.', 'Thumb behind the neck, around the middle, not hooked over.', 'Check each string one at a time. Most buzz comes from the G or B string under the barre.'],
      drill: { kind: 'changes', pair: ['F', 'C'] }, video: 'barre chords for beginners E shape A shape' },
    { id: 'major', stage: 3, title: 'The major scale, one octave', mins: 15, tags: ['write', 'improv', 'finger'], scale: { key: 'G', type: 'major' }, backing: { genre: 'Pop', key: 'G', bpm: 90 },
      why: 'The scale every melody and chord in a key is built from.',
      steps: ['G major from fret 3 on the low E: 3 5 | 2 3 5 on A | 2 4 5 on D.', 'Sing "do re mi" as you play. It ties your ear to your fingers.', 'Play it over the backing track and stop on a note that sounds "finished". It will be G.'],
      drill: { kind: 'scale' }, video: 'G major scale one octave guitar' },
    { id: 'write', stage: 4, title: 'Write a four-chord song', mins: 25, tags: ['write'], chords: ['C', 'G', 'Am', 'F'],
      why: 'Chords I, V, vi and IV hold up thousands of songs. You only need a melody and something to say.',
      steps: ['Loop C G Am F, four strums each.', 'Hum over it until one phrase sticks. Record it on your phone.', 'Change the order (Am F C G) for a sadder verse, keep C G Am F for the chorus.', 'Write two lines about something that happened this week. Fit them to the hummed phrase.'],
      drill: { kind: 'metronome', bpm: 85 }, video: 'how to write a song on guitar four chords' },
    { id: 'phrases', stage: 4, title: 'Soloing over chord changes', mins: 20, tags: ['solo', 'improv'], scale: { key: 'E', type: 'pentMinor' }, backing: { genre: 'Rock', key: 'E minor', bpm: 100 },
      why: 'Great solos follow the chords. Target the notes that belong to each chord as it arrives.',
      steps: ['E minor pentatonic at fret 12 (or open). The chords are Em, C, D.', 'When the chord changes to C, land on a C or E. On D, land on D or F#.', 'Call and answer: play a short phrase, then answer it with a variation.', 'Record one take. Listen back for the one moment you like, and learn that.'],
      drill: { kind: 'scale' }, video: 'soloing over chord changes target notes guitar' },
    { id: 'caged', stage: 4, title: 'Seeing the neck: CAGED', mins: 20, tags: ['mid', 'adv', 'improv', 'band'], chords: ['C', 'A', 'G', 'E', 'D'],
      why: 'Five open shapes, slid up the neck, connect into a map of every chord and scale.',
      steps: ['Play C open. Find the same C chord using the A-shape at fret 3.', 'Then the G-shape at fret 5, E-shape at fret 8, D-shape at fret 10.', 'Notice the roots line up. That is the map.', 'Play a C major pentatonic in each area.'],
      drill: { kind: 'scale' }, video: 'CAGED system explained beginner' }
  ];

  // ---------- built-in songs (traditional / public domain, our own arrangements) ----------
  const SONGS = [
    { id: 'amazing-grace', title: 'Amazing Grace', artist: 'Traditional (J. Newton, 1779)', key: 'G', bpm: 80, feel: '3/4 waltz: one down-strum, two light ones',
      text: '[Verse 1]\nA[G]mazing [G7]grace, how [C]sweet the [G]sound\nThat saved a wretch like [D]me\nI [G]once was [G7]lost, but [C]now am [G]found\nWas [Em]blind, but [D]now I [G]see' },
    { id: 'oh-susanna', title: 'Oh! Susanna', artist: 'Stephen Foster, 1848', key: 'C', bpm: 100, feel: 'Bouncy: bass note, then a strum',
      text: '[Verse]\nI [C]come from Alabama with a banjo on my [G]knee\nI\'m [C]going to Louisiana, my [G]true love for to [C]see\n\n[Chorus]\nOh, [F]Susanna, oh don\'t you [C]cry for me\nFor I [C]come from Alabama with a [G]banjo on my [C]knee' },
    { id: 'rising-sun', title: 'House of the Rising Sun', artist: 'Traditional', key: 'Am', bpm: 75, feel: '6/8: pick the chord one string at a time',
      text: '[Verse 1]\nThere [Am]is a [C]house in [D]New Or[F]leans\nThey [Am]call the [C]Rising [E]Sun\nAnd it\'s [Am]been the [C]ruin of [D]many a poor [F]boy\nAnd [Am]God, I [E]know I\'m [Am]one' },
    { id: 'scarborough-fair', title: 'Scarborough Fair', artist: 'Traditional', key: 'Am', bpm: 90, feel: '3/4, fingerpicked',
      text: '[Verse 1]\n[Am]Are you going to [G]Scarborough [Am]Fair?\n[C]Parsley, [Am]sage, rose[D]mary and [Am]thyme\n[Am]Remember [C]me to one who lives [G]there\n[Am]She once [G]was a true love of [Am]mine' },
    { id: 'red-river', title: 'Red River Valley', artist: 'Traditional', key: 'D', bpm: 95, feel: 'Steady country strum',
      text: '[Verse]\nFrom this [D]valley they say you are [A]going\nWe will miss your bright eyes and sweet [D]smile\nFor they say you are taking the [G]sunshine\nThat has [A]brightened our pathway a[D]while' },
    { id: 'greensleeves', title: 'Greensleeves', artist: 'Traditional, 16th century', key: 'Am', bpm: 85, feel: '3/4, gentle',
      text: '[Verse]\nA[Am]las, my [G]love, you [F]do me [E]wrong\nTo [Am]cast me [G]off dis[E]courteous[E7]ly\nFor [Am]I have [G]loved you [F]well and [E]long\nDe[Am]lighting [E]in your [Am]company\n\n[Chorus]\n[C]Greensleeves was [G]all my [F]joy and [E]more\n[C]Greensleeves was my [G]heart of [E]gold' },
    { id: 'swing-low', title: 'Swing Low, Sweet Chariot', artist: 'Traditional spiritual', key: 'G', bpm: 75, feel: 'Slow, warm strum',
      text: '[Chorus]\nSwing [G]low, sweet [C]chari[G]ot\nComing for to carry me [D]home\nSwing [G]low, sweet [C]chari[G]ot\nComing for to [D]carry me [G]home' },
    { id: 'blues-in-a', title: 'Twelve-Bar Blues in A', artist: 'Practice piece', key: 'A', bpm: 90, feel: 'Shuffle: long-short',
      text: '[Twelve bars]\n[A7]  [A7]  [A7]  [A7]\n[D7]  [D7]  [A7]  [A7]\n[E7]  [D7]  [A7]  [E7]' },
    { id: 'four-chord', title: 'Four-Chord Loop', artist: 'Practice piece for writing', key: 'C', bpm: 85, feel: 'D-DU-UDU, four strums a chord',
      text: '[Loop]\n[C]  [G]  [Am]  [F]\n\n[Sad verse]\n[Am]  [F]  [C]  [G]' }
  ];

  // ---------- backing tracks ----------
  const GENRES = ['Blues', 'Blues shuffle', 'Slow blues', 'Rock', 'Hard rock', 'Metal', 'Funk', 'Jazz', 'Pop', 'Ballad', 'Country', 'Reggae', 'Lo-fi', 'Latin', 'Indie', 'Ambient', 'Punk', 'Soul'];
  const BPMS = [60, 70, 80, 90, 100, 110, 120, 140, 160];
  const PICKS = [
    { genre: 'Slow blues', key: 'A minor', bpm: 65, for: 'First solos', note: 'Lots of room between chords to try one note at a time.' },
    { genre: 'Blues shuffle', key: 'E', bpm: 90, for: '12-bar practice', note: 'The classic. Rhythm first, then the pentatonic at fret 12.' },
    { genre: 'Rock', key: 'E minor', bpm: 100, for: 'Power chords and riffs', note: 'Palm-mute the low strings, open up on the chorus.' },
    { genre: 'Pop', key: 'C', bpm: 90, for: 'Strumming songs', note: 'Strum D-DU-UDU through C G Am F.' },
    { genre: 'Ballad', key: 'G', bpm: 70, for: 'Fingerpicking', note: 'Pick the chord tones slowly and let them ring.' },
    { genre: 'Funk', key: 'D minor', bpm: 95, for: 'Tight rhythm', note: 'Sixteenth-note scratches with Dm7 at fret 5. Try D Dorian for lead.' },
    { genre: 'Country', key: 'G', bpm: 110, for: 'Bass-strum picking', note: 'Bass note, strum, other bass note, strum.' },
    { genre: 'Reggae', key: 'A minor', bpm: 80, for: 'Off-beat chops', note: 'Short up-strums on the "and" only. Mute right after.' },
    { genre: 'Jazz', key: 'F', bpm: 110, for: 'Seventh chords', note: 'Try Fmaj7, Dm7, Gm7, C7 using the movable shapes.' },
    { genre: 'Lo-fi', key: 'D minor', bpm: 75, for: 'Relaxed noodling', note: 'Clean tone, D minor pentatonic, lots of slides.' },
    { genre: 'Metal', key: 'E minor', bpm: 140, for: 'Fast picking', note: 'Tight down-picking on the open low E. Start slower if it gets sloppy.' },
    { genre: 'Ambient', key: 'A', bpm: 60, for: 'Ear training', note: 'Hold long notes and listen to how each one sits against the drone.' }
  ];

  // ---------- plan ----------
  const LEVEL_START = { new: 'meet', few: 'strum', songs: 'du', mid: 'blues12', adv: 'phrases' };
  const LEVEL_ACC = { new: 15, few: 40, songs: 60, mid: 85, adv: 100 };
  const GOAL_TAGS = { song: ['songs'], campfire: ['campfire', 'songs'], improv: ['improv', 'solo'], write: ['write'], barre: ['barre'], finger: ['finger'] };
  const GOAL_MILESTONES = {
    song: ['Pick the song and open it in Songs', 'Play every chord in it cleanly, one at a time', 'Get through the verse at half speed', 'Play the chorus with the right strum', 'Play it start to finish, no stopping', 'Play it at full speed along with the recording'],
    campfire: ['G, C, D and Em ring cleanly', 'D-DU-UDU strum without looking', 'Song 1 by heart', 'Songs 2 and 3 by heart', 'Play and sing at the same time', 'Five songs, played for someone'],
    improv: ['Minor pentatonic box up and down at 60 bpm', 'Three-note phrases over a slow blues', 'Bends that hit the right pitch', 'Target chord notes on the changes', 'A 12-bar solo you could play again', 'Record a solo and keep it'],
    write: ['C G Am F loop at 85 bpm', 'Hum a melody over the loop and record it', 'A verse and a chorus with different chords', 'Words for one verse', 'A whole song structure (verse, chorus, verse, chorus)', 'Record the finished song'],
    barre: ['Fmaj7 and mini F, clean', 'Full F, all six strings ringing', 'Bm (A-shape barre), clean', 'C to F in under a second', 'Any major or minor chord, found with the two shapes', 'A song that needs barre chords, all the way through'],
    finger: ['Thumb on the bass string steady', 'The Am-C-G pattern at 60 bpm', 'A whole song fingerpicked slowly', 'Alternating thumb (Travis) on C', 'Melody notes on top of the pattern', 'One pretty piece, start to finish']
  };
  function lessonOrder(answers) {
    const a = answers || {};
    const tags = new Set([...(GOAL_TAGS[a.goal] || []), ...((a.why || []).map((w) => ({ solo: 'solo', write: 'write', band: 'band', songs: 'songs', friends: 'campfire', calm: 'finger' })[w]).filter(Boolean))]);
    if (a.guitar === 'electric') tags.add('electric');
    for (const m of a.music || []) if (['rock', 'metal', 'punk'].includes(m)) tags.add('rock'); else if (m === 'blues') tags.add('blues');
    // keep stages in order; inside a stage, lessons that match the goal come first; lessons for nobody's goal are kept
    // (they are still good for everyone) but pushed back within their stage
    const score = (l) => (l.tags.includes('all') ? 1 : 0) + l.tags.filter((t) => tags.has(t)).length * 2;
    // stage 1 is the basics in the order they build on each other, so it is never reshuffled
    return LESSONS.slice().sort((x, y) => x.stage - y.stage || (x.stage === 1 ? 0 : score(y) - score(x)) || LESSONS.indexOf(x) - LESSONS.indexOf(y));
  }
  function buildPlan(answers) {
    const a = answers || {};
    const order = lessonOrder(a);
    const startId = LEVEL_START[a.level] || 'meet';
    const startStage = (LESSONS.find((l) => l.id === startId) || LESSONS[0]).stage;
    // everything in earlier stages counts as known for players who start later on
    const done = a.level && a.level !== 'new' ? order.filter((l) => l.stage < startStage || (l.stage === startStage && LESSONS.indexOf(l) < LESSONS.findIndex((x) => x.id === startId))).map((l) => l.id) : [];
    return {
      order: order.map((l) => l.id),
      done,
      accuracy: LEVEL_ACC[a.level] !== undefined ? LEVEL_ACC[a.level] : 30,
      minutes: +a.minutes || 15,
      milestones: (GOAL_MILESTONES[a.goal] || GOAL_MILESTONES.song).map((t) => ({ text: t, done: false })),
      left: a.hand === 'left'
    };
  }
  const GOAL_TEXT = { song: 'Play one favourite song start to finish', campfire: 'Lead five sing-along songs', improv: 'Make up a solo over a backing track', write: 'Finish a song of my own', barre: 'Get barre chords clean', finger: 'Fingerpick a pretty piece' };

  const api = { QUIZ, LESSONS, SONGS, GENRES, BPMS, PICKS, buildPlan, lessonOrder, GOAL_TEXT, GOAL_MILESTONES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.hsGuitarLessons = api;
})(typeof window !== 'undefined' ? window : this);
