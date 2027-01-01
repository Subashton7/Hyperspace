/* GEOGRAPHY textbook era: ancient and imperial Asia. Own words; the pages we read are listed in src. */
(function () {
  const W = t => 'https://en.wikipedia.org/wiki/' + t;
  const P = (name, modern, lat, lon, from, to, status, note) => ({ name, modern, lat, lon, from, to, status: status || 'certain', ...(note ? { note } : {}) });
  const Q = (q, a, ...wrong) => ({ q, a, wrong });

  GEO.put('eras/asia', {
    id: 'asia', name: 'Ancient and imperial Asia', from: -3300, to: 1857,
    view: { lat: 28, lon: 100, zoom: 3 },
    intro: 'Five thousand years across half the world\'s people: the brick cities of the Indus, the emperors of China, the kings of Korea, the shoguns of Japan, the temple builders of South-East Asia and the Mughals of India. Move the slider slowly here. China grows, splits and joins again like something breathing.',
    pages: [
      {
        id: 'asia-indus', title: 'The cities with no known kings', year: -2600, yearTo: -1900, lat: 27.329, lon: 68.139,
        text: [
          'While the Egyptians were building pyramids, people along the Indus River were building something less showy and, for daily life, more useful: tidy brick cities with drains. Mohenjo-daro had streets laid out in a grid, hundreds of wells, and covered drains running along the main roads.',
          'Between about 2600 and 1900 BC this was the most widespread of the early civilisations, covering much of today\'s Pakistan and north-west India and reaching into Afghanistan. Yet nobody has found a clear royal palace, a giant tomb or a statue naming a king. Who ran these places is an open question.',
          'Their writing does not help, because we cannot read it. It survives as short rows of signs on small stone seals, often with an animal underneath. Dozens of people have claimed to crack it. None has convinced the rest.',
          'After about 1900 BC the big cities emptied out. A drying climate and shifting rivers are the leading suspects. People did not vanish: they moved to smaller towns and villages, mostly further east.'
        ],
        pic: 'pics/asia-mohenjo-daro.webp',
        quiz: [
          Q('What stands out about Mohenjo-daro?', 'Planned streets with covered drains', 'A huge pyramid', 'The oldest known paper'),
          Q('Why do we know so little about its rulers?', 'Its writing has not been deciphered', 'Its cities are under the sea', 'It was only found in 2008'),
          Q('Which river fed these cities?', 'The Indus', 'The Ganges', 'The Yellow River')
        ],
        src: [W('Indus_Valley_Civilisation'), W('Mohenjo-daro'), W('Harappa'), W('Indus_script')]
      },
      {
        id: 'asia-shang', title: 'Questions burned into bone', year: -1250, yearTo: -1046, lat: 36.123, lon: 114.319,
        text: [
          'Will it rain? Will the queen\'s toothache pass? Should the king attack? In the last capital of the Shang kings, near today\'s Anyang, diviners wrote questions like these on ox shoulder blades and turtle shells. Then they pressed a hot rod to the bone and read the cracks as an answer.',
          'Those notes are the oldest Chinese writing we have, and many of the signs are the ancestors of characters in use today. Museums and collections hold roughly 130,000 inscriptions.',
          'They were nearly lost to medicine. For years villagers dug the bones up and sold them as "dragon bones", to be ground into powder. In 1899 scholars noticed the writing, followed the trail back to Anyang, and found a capital that had been known only from books.',
          'The Shang were superb bronze casters, and they also buried human victims with their kings. Both facts come out of the same ground.'
        ],
        pic: 'pics/asia-oracle-bone.webp',
        quiz: [
          Q('What were oracle bones used for?', 'Asking about the future', 'Paying taxes', 'Building walls'),
          Q('What were people doing with many of the bones before 1899?', 'Grinding them up as medicine', 'Carving them into flutes', 'Selling them to Japan as maps'),
          Q('The last Shang capital lies near which modern city?', 'Anyang', 'Shanghai', 'Hong Kong')
        ],
        src: [W('Oracle_bone'), W('Yinxu'), W('Shang_dynasty')]
      },
      {
        id: 'asia-ashoka', title: 'The emperor who said sorry in stone', year: -261, yearTo: -232, lat: 20.183, lon: 85.833,
        text: [
          'Around 268 BC Ashoka took over the Maurya Empire, which stretched from Afghanistan to Bangladesh. About eight years in, he conquered Kalinga on the east coast. It was a slaughter, and his own inscriptions say so.',
          'Then he did something very unusual for a conqueror. He had his regret carved into rock for anyone to read, and turned to the Buddha\'s teaching. More than thirty of his messages survive on boulders, cave walls and polished pillars in India, Pakistan, Nepal, Afghanistan and Bangladesh.',
          'They ask for kindness to servants, respect between religions and less killing of animals. They are also the oldest Indian texts we can date. Some in the far west are in Greek and Aramaic, because that is what people there read.',
          'A fair warning: the kindly Ashoka we know is largely the one he chose to publish. He also kept his army, and he never gave Kalinga back.'
        ],
        pic: 'pics/asia-ashoka-pillar.webp',
        overlay: {
          type: 'lines', label: 'Where some of Ashoka\'s messages were carved', parts: [
            { name: 'From the capital to Kandahar (Greek and Aramaic edict)', line: [[85.14, 25.61], [77.22, 28.61], [72.79, 33.75], [71.5, 34.0], [65.71, 31.61]], from: -260, to: -232, status: 'approx' },
            { name: 'From the capital to Dhauli in Kalinga', line: [[85.14, 25.61], [85.83, 20.18]], from: -261, to: -232, status: 'approx' },
            { name: 'From the capital to Girnar in the west', line: [[85.14, 25.61], [77.74, 23.48], [75.78, 23.18], [70.48, 21.52]], from: -258, to: -232, status: 'approx' }
          ]
        },
        quiz: [
          Q('Which conquest did Ashoka publicly regret?', 'Kalinga', 'Delhi', 'Sri Lanka'),
          Q('How did he spread his message?', 'Carved on rocks and pillars', 'Printed in books', 'Painted on silk maps'),
          Q('Why are some of his messages in Greek?', 'People in the far west of his empire read it', 'He was born in Athens', 'It was the language of the Buddha')
        ],
        src: [W('Ashoka'), W('Edicts_of_Ashoka'), W('Maurya_Empire'), W('Kalinga_War')]
      },
      {
        id: 'asia-qin', title: 'One man ties China together', year: -221, yearTo: -210, lat: 34.385, lon: 109.273,
        text: [
          'For about 250 years seven big states fought over the land we call China. In 221 BC the king of Qin beat the last of them and gave himself a brand-new title: First Emperor. Emperors used that title for the next two thousand years.',
          'He ruled like an engineer. One script, one set of weights, one coin, one width for cart axles. He also joined up older frontier walls in the north. This is the beginning of the Great Wall story, not the neat stone wall on postcards. That one is mostly Ming work, 1,600 years younger.',
          'He spent years preparing to rule after death as well. In 1974 farmers digging a well near his tomb hit a clay head. Under their field stood an army: an estimated 8,000 soldiers, with chariots and horses, buried with him around 210 BC.',
          'His dynasty barely outlived him. It collapsed within four years. The idea that China should be one country did not.'
        ],
        pic: 'pics/asia-terracotta-army.webp',
        quiz: [
          Q('What did the First Emperor standardise?', 'Writing, weights and coins', 'Tea and silk prices', 'Temple statues'),
          Q('How was the Terracotta Army found?', 'Farmers were digging a well', 'A satellite photo', 'An old map'),
          Q('Most of the Great Wall you see on postcards was built by the...', 'Ming dynasty', 'Qin dynasty', 'Mongols')
        ],
        src: [W('Qin_Shi_Huang'), W('Terracotta_Army'), W('Great_Wall_of_China')]
      },
      {
        id: 'asia-people', title: 'Counting everybody', year: 2, yearTo: 1851, lat: 34.308, lon: 108.858,
        text: [
          'Chinese officials counted households so they could tax them, and a surprising number of those counts survive. The Han dynasty, which ruled for most of the years from 202 BC to 220 AD, recorded nearly 60 million people around the year 1. That rivals the whole Roman Empire of the same time.',
          'Read the chart as a story. The drop after 200 is the fall of the Han and the wars that followed. The climb around 1100 is the Song, when quick-ripening rice gave two crops a year. After 1700 the line shoots up under the Qing.',
          'Now the catch. An emperor\'s count is a list of taxpayers, not of people. After the An Lushan rebellion (755-763) the registers lost tens of millions of names. Some of those people had died. Many had simply fled and stopped being written down. Historians still argue about the share of each.',
          'That is why the chart uses modern estimates, not the raw lists. For the Tang peak around 755 the estimates run from 53 to 90 million.'
        ],
        pic: 'pics/asia-han-tower.webp',
        chart: {
          type: 'line', title: 'People in China, modern estimates', unit: 'million people',
          x: ['1 AD', '280', '606', '705', '1014', '1200', '1393', '1500', '1600', '1700', '1750', '1791', '1821'],
          y: [65, 38, 46, 48, 54, 122, 65, 110, 160, 160, 225, 303, 384],
          src: W('Population_history_of_China')
        },
        quiz: [
          Q('Why did old Chinese governments count people?', 'To tax them', 'To hold elections', 'To draw maps'),
          Q('Why can a census drop by millions without that many deaths?', 'People fled and were not registered', 'The numbers were in a secret code', 'Children were counted twice'),
          Q('What helped the population grow under the Song?', 'Faster rice with two crops a year', 'Potatoes from Peru', 'A ban on war')
        ],
        src: [W('Population_history_of_China'), W('Han_dynasty'), W('An_Lushan_rebellion')]
      },
      {
        id: 'asia-gupta', title: 'India writes down nothing, and it changes everything', year: 499, yearTo: 628, lat: 25.137, lon: 85.444,
        text: [
          'The Gupta kings ruled much of north India from the 300s to the 500s. People have often called it a golden age. Some historians push back on that label, but the thinking done then is hard to argue with.',
          'In 499 a 23-year-old named Aryabhata set out a book of mathematics and astronomy in verse. He explained the daily wheeling of the stars by saying the Earth itself turns. In 628 Brahmagupta wrote down rules for doing sums with zero, treating it as a number like any other. Try long division in Roman numerals and you will see why that mattered.',
          'The digits you use every day grew out of this work. They travelled west through the Arabic-speaking world, which is why Europe called them Arabic numerals.',
          'Meanwhile Nalanda, founded around 427, drew Buddhist students from as far as China, Korea and Java for centuries. It is often called the first residential university. Careful scholars say "great monastery and centre of learning" instead.'
        ],
        pic: 'pics/asia-nalanda.webp',
        quiz: [
          Q('What did Brahmagupta write rules for in 628?', 'Calculating with zero', 'Making gunpowder', 'Printing books'),
          Q('How did Aryabhata explain the moving stars?', 'The Earth turns', 'The sky is a lamp', 'The Moon pulls them'),
          Q('What was Nalanda?', 'A great Buddhist centre of learning', 'A Gupta warship', 'A silk market')
        ],
        src: [W('Gupta_Empire'), W('Aryabhata'), W('Brahmagupta'), W('Nalanda_mahavihara')]
      },
      {
        id: 'asia-tang-song', title: 'The biggest cities on Earth', year: 750, yearTo: 1279, lat: 34.795, lon: 114.345,
        text: [
          'In the 700s the place to be was Chang\'an, the Tang capital. It was probably the largest city in the world, with foreign merchants, foreign music and temples of several religions. You know the place: it is today\'s Xi\'an, next to the First Emperor\'s clay army.',
          'What fed the capitals was the Grand Canal. Emperor Yang of the Sui finished joining it up in 609, so southern rice could float north. It is still the longest artificial waterway in the world.',
          'Then came the Song (960-1279), less military and far more commercial. Kaifeng and later Hangzhou each grew past a million people by many estimates. The Song used movable type, coal for iron-making, paper money, and gunpowder. The oldest written gunpowder recipe is in a Song army manual of 1044.',
          'It was also a dynasty that lost. The Jin took the north in 1127 and the court fled to Hangzhou. The Mongols took the rest in 1279. Rich and clever did not mean safe.'
        ],
        pic: 'pics/asia-qingming-scroll.webp',
        overlay: {
          type: 'lines', label: 'The Grand Canal about 609, and the later straight route to Beijing', parts: [
            { name: 'Sui canal: Hangzhou to Luoyang', line: [[120.17, 30.25], [120.6, 31.3], [119.45, 32.2], [118.5, 33.2], [116.6, 33.9], [114.35, 34.8], [112.45, 34.62]], from: 609, to: 1127, status: 'approx' },
            { name: 'Sui canal: Luoyang to near Beijing', line: [[112.45, 34.62], [114.2, 35.6], [115.7, 37.4], [116.8, 38.6], [116.41, 39.9]], from: 609, to: 1127, status: 'approx' },
            { name: 'Later direct route through Shandong', line: [[118.5, 33.2], [117.3, 34.5], [116.5, 35.6], [115.9, 36.6], [116.8, 38.6]], from: 1293, to: 1855, status: 'approx' }
          ]
        },
        quiz: [
          Q('What did the Grand Canal mainly move?', 'Southern grain to the north', 'Elephants to India', 'Soldiers to Japan'),
          Q('Chang\'an is today\'s...', 'Xi\'an', 'Beijing', 'Guangzhou'),
          Q('What happened in 1127?', 'The Song lost the north and moved south', 'The Great Wall was finished', 'China reached Australia')
        ],
        src: [W('Tang_dynasty'), W('Chang%27an'), W('Grand_Canal_(China)'), W('Song_dynasty'), W('Economy_of_the_Song_dynasty'), W('Gunpowder')]
      },
      {
        id: 'asia-korea', title: 'Korea: three kingdoms and a king who made an alphabet', year: 660, yearTo: 1598, lat: 37.56, lon: 126.99,
        text: [
          'For centuries Korea was three rival kingdoms. Goguryeo held the north and a large part of Manchuria. Baekje sat in the south-west, Silla in the south-east. Silla, the smallest, teamed up with Tang China and swallowed the other two in the 660s.',
          'The next great kingdom, Goryeo (918-1392), gave the country the name foreigners use: Korea. In 1377 one of its temples printed a Buddhist book, the Jikji, with movable metal type. It is the oldest such book still in existence, 78 years older than Gutenberg\'s Bible.',
          'Korean was then written with Chinese characters, which fitted the language badly and took years to learn. So in the 1440s King Sejong had a new alphabet made, published in 1446. Scholars looked down on it for ages. Today it is the pride of both Koreas.',
          'In 1592 Japan invaded with a huge army, aiming for China. Korean ships under Admiral Yi Sun-sin kept cutting the supply line, Ming China sent troops, and by 1598 the invaders were gone. Korea was left in ruins.'
        ],
        pic: 'pics/asia-hangul.webp',
        chart: {
          type: 'bar', title: 'How long each Korean state lasted (traditional dates)', unit: 'years',
          x: ['Goguryeo', 'Baekje', 'Silla', 'Goryeo', 'Joseon'], y: [704, 677, 991, 474, 505],
          src: W('Three_Kingdoms_of_Korea')
        },
        quiz: [
          Q('Where does the name Korea come from?', 'The kingdom of Goryeo', 'A Dutch sailor', 'The river Kor'),
          Q('What did King Sejong have made?', 'A new alphabet', 'A wall across Korea', 'The first compass'),
          Q('How did Admiral Yi hurt the Japanese invasion?', 'He cut their supply ships', 'He burned Kyoto', 'He flooded Seoul')
        ],
        src: [W('Three_Kingdoms_of_Korea'), W('Silla'), W('Goryeo'), W('Jikji'), W('Hangul'), W('Imjin_War'), W('Yi_Sun-sin'), W('Joseon')]
      },
      {
        id: 'asia-japan', title: 'Japan: emperors, warlords, shoguns', year: 794, yearTo: 1868, lat: 35.012, lon: 135.768,
        text: [
          'Japan\'s first lasting capital, Nara, was laid out in 710 as a smaller copy of Chang\'an. In 794 the court moved to Heian, today\'s Kyoto, and slowly became its own thing. Court ladies wrote in a new Japanese script, and one of them, Murasaki Shikibu, produced The Tale of Genji.',
          'Power leaked away from the palace. From the late 1100s military rulers called shoguns governed, and emperors mostly held ceremonies. From 1467 the country broke into more than a century of civil war between regional lords.',
          'It ended at Sekigahara in 1600, when Tokugawa Ieyasu won. His family ruled from a castle town called Edo for over 250 years of peace. The trick was simple: every lord had to live in Edo every other year. They spent their money on travel, not on rebellion.',
          'The same peace closed the door. From the 1630s Japanese people could not leave, and the only Westerners allowed were Dutch traders on Dejima, a tiny man-made island at Nagasaki. Edo, meanwhile, passed a million people. It is now called Tokyo.'
        ],
        pic: 'pics/asia-sekigahara.webp',
        chart: {
          type: 'timeline', title: 'Who held power in Japan', unit: 'year',
          x: ['Court at Nara', 'Court at Kyoto', 'Kamakura shoguns', 'Civil wars begin', 'Tokugawa win at Sekigahara', 'Nobody may leave', 'Emperor back in charge'],
          y: [710, 794, 1185, 1467, 1600, 1635, 1868],
          src: W('Edo_period')
        },
        quiz: [
          Q('What is Edo called today?', 'Tokyo', 'Osaka', 'Nagasaki'),
          Q('How did the shoguns keep the lords in line?', 'They had to live in Edo every other year', 'They were paid in gold', 'They were sent to China'),
          Q('What was Dejima?', 'A small island where Dutch traders lived', 'The emperor\'s palace', 'A samurai sword'),
          Q('Which older city was modelled on Chang\'an?', 'Nara', 'Edo', 'Sapporo')
        ],
        src: [W('Nara_period'), W('Heian_period'), W('Sengoku_period'), W('Edo_period'), W('Sankin-k%C5%8Dtai'), W('Dejima'), W('Edo')]
      },
      {
        id: 'asia-southeast', title: 'Temple cities and sea kingdoms', year: 800, yearTo: 1431, lat: 13.433, lon: 103.833,
        text: [
          'Find the narrow strait between Sumatra and Malaysia. Whoever held it could tax nearly every ship between India and China. From the 600s that was Srivijaya, a Malay kingdom at Palembang. A Chinese monk, Yijing, stopped there in 671 and found it a fine place to study Buddhism.',
          'On Java, builders raised Borobudur around 800: a stone hill of terraces with more than 2,600 carved panels and 504 Buddhas, climbed in a slow spiral.',
          'On the mainland the Khmer kings built Angkor. Angkor Wat, from the 1100s, is the largest religious complex on Earth. It began as a Hindu temple and became a Buddhist one, and monks still use it. Laser scans from the air have shown a low, green, spread-out city of about 390 square miles around it. It ran on canals and reservoirs, and could have fed 750,000 people or more.',
          'In Myanmar the plain of Bagan once held over 10,000 temples and monasteries. More than 2,000 still stand. Angkor was sacked by Ayutthaya, in today\'s Thailand, in 1431, and the Khmer court moved south.'
        ],
        pic: 'pics/asia-angkor-wat.webp',
        chart: {
          type: 'timeline', title: 'Kingdoms and temples of South-East Asia', unit: 'year',
          x: ['Yijing visits Srivijaya', 'Borobudur built (about)', 'Khmer kingdom founded', 'Angkor Wat begun', 'Majapahit founded', 'Angkor sacked'],
          y: [671, 800, 802, 1113, 1293, 1431],
          src: W('Angkor')
        },
        quiz: [
          Q('Why was Srivijaya rich?', 'It controlled the sea strait between India and China', 'It had the largest gold mine', 'It sold horses'),
          Q('Angkor Wat was first built for which religion?', 'Hinduism', 'Islam', 'Christianity'),
          Q('What showed how big Angkor really was?', 'Laser scans from the air', 'A Roman map', 'Old photographs')
        ],
        src: [W('Srivijaya'), W('Borobudur'), W('Angkor'), W('Angkor_Wat'), W('Bagan')]
      },
      {
        id: 'asia-ming', title: 'The Ming: a palace, a wall and a closed gate', year: 1368, yearTo: 1644, lat: 39.916, lon: 116.391,
        text: [
          'In 1368 a former beggar monk drove the Mongols out of China and founded the Ming dynasty. His son, the Yongle Emperor, moved the capital north to Beijing and built the Forbidden City there between 1406 and 1420. Ordinary people could not enter for five centuries.',
          'The Ming feared the northern steppe above everything. Wall after wall went up, this time in brick and stone. A modern survey put the Ming wall at about 5,500 miles, counting trenches, hills and rivers used as barriers. Add every dynasty together and you get about 13,170 miles of works.',
          'And no, you cannot see it from the Moon. It is long but very narrow, and much the same colour as the ground.',
          'The wall did not save them. In 1644 rebels took Beijing from inside, and a Ming general opened the pass at Shanhai, where the wall meets the sea, to the Manchus. They stayed and ruled as the Qing until 1912.'
        ],
        pic: 'pics/asia-forbidden-city.webp',
        chart: {
          type: 'bar', title: 'What the Ming wall is made of (length)', unit: 'miles',
          x: ['Built wall', 'Trenches', 'Hills and rivers', 'All together'], y: [3889, 223, 1387, 5500],
          src: W('Great_Wall_of_China')
        },
        overlay: {
          type: 'lines', label: 'Main line of the Ming wall (simplified)', parts: [
            { name: 'Ming wall', line: [[98.22, 39.8], [100.5, 38.9], [102.6, 37.9], [104.5, 37.4], [106.2, 38.4], [107.4, 37.8], [109.7, 38.3], [111.4, 39.6], [113.3, 40.4], [115.0, 40.8], [116.56, 40.43], [118.0, 40.5], [119.75, 40.01]], from: 1470, to: 1644, status: 'approx' }
          ]
        },
        quiz: [
          Q('Which emperor built the Forbidden City?', 'Yongle', 'The First Emperor', 'Kublai Khan'),
          Q('Can you see the Great Wall from the Moon?', 'No, it is far too narrow', 'Yes, with bare eyes', 'Only at night'),
          Q('How did the Manchus get through in 1644?', 'A Ming general opened the gate', 'They dug a tunnel', 'They sailed around Korea')
        ],
        src: [W('Ming_dynasty'), W('Forbidden_City'), W('Great_Wall_of_China'), W('Shanhai_Pass')]
      },
      {
        id: 'asia-mughal', title: 'The Mughals: tigers, taxes and a white tomb', year: 1526, yearTo: 1857, lat: 27.175, lon: 78.042,
        text: [
          'Babur was a prince from Central Asia who kept losing his home town. So he went looking for a new kingdom. In 1526 at Panipat, north of Delhi, he beat the Sultan of Delhi and started the Mughal Empire. The word is a form of "Mongol". He claimed both Genghis Khan and Timur as ancestors.',
          'His grandson Akbar made it last. A Muslim ruling mostly Hindus, he gave Hindus high office, dropped the special tax on non-Muslims, and held debates between faiths at his new city of Fatehpur Sikri. Not all his successors were as open.',
          'In 1631 Mumtaz Mahal died in childbirth, and her husband Shah Jahan ordered a tomb for her in Agra. The main building of the Taj Mahal was finished in 1648. He is buried there beside her.',
          'Cotton cloth paid for it all. In the early 1700s India made about a quarter of the world\'s manufactured goods. After 1707 the empire shrank, and the East India Company moved into the gaps. The British removed the last emperor in 1857.'
        ],
        pic: 'pics/asia-taj-mahal.webp',
        quiz: [
          Q('Where did Babur win his empire in 1526?', 'Panipat', 'Plassey', 'Agra'),
          Q('What is the Taj Mahal?', 'A tomb', 'A fort', 'A palace'),
          Q('What was Mughal India\'s great export?', 'Cotton cloth', 'Rubber', 'Coffee')
        ],
        src: [W('Mughal_Empire'), W('Akbar'), W('Taj_Mahal'), W('Fatehpur_Sikri')]
      },
      {
        id: 'asia-maps', title: 'How they pictured the world', year: 1137, yearTo: 1620, lat: 34.261, lon: 108.942,
        text: [
          'Stand in front of a stone slab in Xi\'an, carved in 1137, and you see China\'s coast and rivers drawn astonishingly well on a grid of squares. Each square stands for 100 li, an old Chinese mile measure. The Map of the Tracks of Yu is named after a legendary king who tamed the floods. The official Pei Xiu had written rules for scale and distance in the 200s.',
          'In Japan the Gyoki maps drew the provinces as soft, rounded shapes like a bunch of balloons. Shape hardly mattered. What mattered was the roads: which province you passed through on the way to the capital.',
          'In India many religious pictures of the world put Mount Meru in the middle and Jambudvipa, the land of the rose-apple tree, around it. This was a map of meaning, and nobody used it to find a harbour.',
          'Then look at the Korean Kangnido of 1402. China is enormous in the centre and Korea is proudly oversized. But on the left hangs a thin Africa with a clear southern tip, 86 years before a Portuguese ship rounded it. The knowledge came through Muslim geographers and the Mongols. By the early 1600s the Selden Map shows Chinese sea lanes fanning out from Fujian to Nagasaki, Vietnam and Malaysia.'
        ],
        pic: 'pics/asia-kangnido.webp',
        chart: {
          type: 'timeline', title: 'Asian maps through time (about when)', unit: 'year',
          x: ['Qin maps on wood', 'Pei Xiu\'s map rules', 'Gyoki-style maps begin', 'Stone grid map of China', 'Kangnido', 'Selden Map'],
          y: [-300, 268, 750, 1137, 1402, 1620],
          src: W('Cartography_of_China')
        },
        quiz: [
          Q('What is special about the stone map of 1137?', 'It uses a grid with a fixed scale', 'It shows America', 'It is made of gold'),
          Q('Which surprising continent shape is on the Kangnido?', 'Africa with its southern tip', 'Antarctica', 'Australia'),
          Q('What mattered most on Japan\'s Gyoki maps?', 'The routes to the capital', 'Exact coastlines', 'Mountain heights')
        ],
        src: [W('Cartography_of_China'), W('Gangnido'), W('Japanese_maps'), W('Jambudv%C4%ABpa'), W('Pei_Xiu'), W('Selden_Map')]
      }
    ],
    places: [
      P('Mohenjo-daro', 'near Larkana, Pakistan', 27.329, 68.139, -2500, -1700),
      P('Harappa', 'near Sahiwal, Pakistan', 30.633, 72.867, -3300, -1300),
      P('Dholavira', 'Gujarat, India', 23.886, 70.217, -2600, -1500),
      P('Lothal', 'Gujarat, India', 22.521, 72.249, -2400, -1600),
      P('Yin (last Shang capital)', 'Anyang, China', 36.123, 114.319, -1250, -1046),
      P('Sanxingdui', 'near Chengdu, China', 30.994, 104.2, -1600, -1000, 'certain', 'Ancient name unknown. Famous for bronze masks with huge eyes.'),
      P('Pataliputra', 'Patna, India', 25.611, 85.144, -490, 550),
      P('Taxila', 'near Islamabad, Pakistan', 33.746, 72.787, -600, 500),
      P('Dhauli (Kalinga)', 'near Bhubaneswar, India', 20.183, 85.833, -261, 200, 'traditional', 'Traditional site of the Kalinga battle; the rock carving itself is certain.'),
      P('Sanchi', 'Madhya Pradesh, India', 23.479, 77.74, -250, 1200),
      P('Bodh Gaya', 'Bihar, India', 24.695, 84.993, -500, 1300),
      P('Anuradhapura', 'Sri Lanka', 8.335, 80.411, -380, 1017),
      P('Xianyang and the First Emperor\'s tomb', 'near Xi\'an, China', 34.382, 109.254, -350, -206),
      P('Chang\'an', 'Xi\'an, China', 34.308, 108.858, -202, 907),
      P('Luoyang', 'Luoyang, China', 34.659, 112.424, -770, 938),
      P('Nalanda', 'Bihar, India', 25.137, 85.444, 427, 1400),
      P('Ujjain', 'Ujjain, India', 23.183, 75.777, -500, 1300),
      P('Ajanta', 'Maharashtra, India', 20.553, 75.7, -200, 650),
      P('Thanjavur', 'Tamil Nadu, India', 10.787, 79.138, 850, 1279),
      P('Gungnae (Goguryeo)', 'Ji\'an, China', 41.123, 126.181, 3, 427),
      P('Pyongyang', 'Pyongyang, North Korea', 39.017, 125.748, 427, 668),
      P('Sabi (Baekje)', 'Buyeo, South Korea', 36.282, 126.912, 538, 660),
      P('Seorabeol (Silla)', 'Gyeongju, South Korea', 35.85, 129.217, -57, 935),
      P('Gaegyeong (Goryeo)', 'Kaesong, North Korea', 37.972, 126.553, 919, 1392),
      P('Hanseong / Hanyang (Joseon)', 'Seoul, South Korea', 37.56, 126.99, 1394, 1897),
      P('Heijo-kyo', 'Nara, Japan', 34.685, 135.805, 710, 784),
      P('Heian-kyo', 'Kyoto, Japan', 35.012, 135.768, 794, 1868),
      P('Kamakura', 'Kamakura, Japan', 35.319, 139.547, 1185, 1333),
      P('Osaka Castle', 'Osaka, Japan', 34.687, 135.526, 1583, 1868),
      P('Edo', 'Tokyo, Japan', 35.688, 139.754, 1457, 1868),
      P('Dejima', 'Nagasaki, Japan', 32.744, 129.873, 1636, 1856),
      P('Sekigahara', 'Gifu, Japan', 35.365, 136.467, 1600, 1600),
      P('Srivijaya', 'Palembang, Indonesia', -2.983, 104.764, 671, 1025, 'approx', 'Most scholars place the capital at Palembang; it may have moved.'),
      P('Borobudur', 'Java, Indonesia', -7.608, 110.204, 800, 1000),
      P('Majapahit', 'Trowulan, Java, Indonesia', -7.55, 112.367, 1293, 1527),
      P('Angkor (Yasodharapura)', 'Siem Reap, Cambodia', 13.433, 103.833, 889, 1431),
      P('Pagan', 'Bagan, Myanmar', 21.172, 94.86, 849, 1297),
      P('Sukhothai', 'Sukhothai, Thailand', 17.021, 99.704, 1238, 1438),
      P('Ayutthaya', 'Ayutthaya, Thailand', 14.352, 100.558, 1351, 1767),
      P('Thang Long', 'Hanoi, Vietnam', 21.024, 105.841, 1010, 1802),
      P('Bianjing', 'Kaifeng, China', 34.795, 114.345, 960, 1127),
      P('Lin\'an', 'Hangzhou, China', 30.25, 120.168, 1138, 1276),
      P('Yingtian', 'Nanjing, China', 32.061, 118.779, 1368, 1421),
      P('Beijing', 'Beijing, China', 39.904, 116.408, 1421, 1857),
      P('Jiayu Pass', 'Jiayuguan, China', 39.801, 98.216, 1372, 1644),
      P('Shanhai Pass', 'Qinhuangdao, China', 40.009, 119.754, 1381, 1644),
      P('Jingdezhen', 'Jingdezhen, China', 29.294, 117.204, 1004, 1857),
      P('Vijayanagara', 'Hampi, India', 15.335, 76.462, 1336, 1565),
      P('Delhi', 'Delhi, India', 28.667, 77.217, 1206, 1857),
      P('Panipat', 'Haryana, India', 29.387, 76.97, 1526, 1761),
      P('Agra', 'Agra, India', 27.18, 78.02, 1526, 1857),
      P('Fatehpur Sikri', 'Uttar Pradesh, India', 27.091, 77.661, 1571, 1585),
      P('Lhasa', 'Lhasa, Tibet', 29.654, 91.118, 640, 1857)
    ]
  });
})();
