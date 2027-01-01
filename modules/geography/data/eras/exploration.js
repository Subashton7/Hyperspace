/* GEOGRAPHY textbook era: voyages, empires and the race to map the world. Own words; sources in src. */
(function () {
  const W = t => 'https://en.wikipedia.org/wiki/' + t;
  const P = (name, modern, lat, lon, from, to, status, note) => ({ name, modern, lat, lon, from, to, status: status || 'certain', ...(note ? { note } : {}) });
  const Q = (q, a, ...wrong) => ({ q, a, wrong });
  const SV = 'https://legacy.slavevoyages.org/assessment/estimates';

  GEO.put('eras/exploration', {
    id: 'exploration', name: 'Voyagers, empires and the slave trade', from: -1300, to: 1914,
    view: { lat: 5, lon: -20, zoom: 1.4 },
    intro: 'The world was explored long before Europeans set out, above all by Pacific Islanders who found specks of land in the largest ocean on Earth. What changed after 1400 is that every coast got tied to every other. That brought maps, money and chocolate, and it brought conquest and the slave trade. Both are told here.',
    pages: [
      {
        id: 'exploration-pacific', title: 'The greatest sailors in history', year: -1300, yearTo: 1300, lat: -16.82, lon: -151.44,
        text: [
          'The Pacific is bigger than all the land on Earth put together. People settled nearly every habitable island in it, with no metal, no compass and no written chart. The first wave, the Lapita people, reached Tonga and Samoa by about 900 BC. Then, after a long pause, their Polynesian descendants pushed on.',
          'In a few centuries they reached three corners of a triangle with sides of about 4,500 miles: Hawaii, Rapa Nui (Easter Island) and, around 1300, New Zealand. They touched South America as well, or someone from there touched them. The sweet potato, a South American plant, was growing in Polynesia centuries before Columbus.',
          'They steered by the rising points of stars, the feel of swells bending round islands, clouds and birds. It was a science, learned by heart over many years from a master.',
          'Western scholars doubted it for a long time. So in 1976 the canoe Hokule\'a sailed from Hawaii to Tahiti, about 2,600 miles, with no instruments, guided by Mau Piailug of Micronesia. It arrived where he said it would.'
        ],
        pic: 'pics/exploration-hokulea.webp',
        overlay: {
          type: 'lines', label: 'Settling the Pacific (simplified; dates debated)', parts: [
            { name: 'Lapita people to Tonga and Samoa', line: [[150.5, -5.5], [160, -9.4], [167, -15.4], [165, -21.1], [178, -17.8], [180, -18.5]], from: -1300, to: -800, status: 'approx' },
            { name: 'Lapita, across the date line', line: [[-180, -18.5], [-175.2, -21.1], [-172, -13.8]], from: -900, to: -800, status: 'approx' },
            { name: 'On to Tahiti and the Marquesas', line: [[-172, -13.8], [-159.8, -21.2], [-149.47, -17.67], [-139, -9.75]], from: 900, to: 1150, status: 'approx' },
            { name: 'To Hawaii', line: [[-139, -9.75], [-155.44, 19.59]], from: 1000, to: 1200, status: 'approx' },
            { name: 'To Rapa Nui', line: [[-139, -9.75], [-135, -23.1], [-109.35, -27.12]], from: 1100, to: 1250, status: 'approx' },
            { name: 'To New Zealand', line: [[-149.47, -17.67], [-159.8, -21.2], [-180, -32]], from: 1250, to: 1300, status: 'approx' },
            { name: 'New Zealand landfall', line: [[180, -32], [175.7, -36.83]], from: 1250, to: 1300, status: 'approx' }
          ]
        },
        quiz: [
          Q('What are the three corners of the Polynesian triangle?', 'Hawaii, Rapa Nui, New Zealand', 'Fiji, Japan, Peru', 'Guam, Tahiti, Australia'),
          Q('Which plant hints at contact with South America?', 'Sweet potato', 'Rice', 'Taro'),
          Q('What did the canoe Hokule\'a prove in 1976?', 'That the old way of navigating works', 'That the Earth is round', 'That canoes sink')
        ],
        src: [W('Polynesian_navigation'), W('Lapita_culture'), W('H%C5%8Dk%C5%ABle%CA%BBa'), W('Polynesia')]
      },
      {
        id: 'exploration-zheng-he', title: 'China\'s giant fleets, and why they stopped', year: 1405, yearTo: 1433, lat: 32.061, lon: 118.779,
        text: [
          'Between 1405 and 1433 the Ming emperors sent seven huge fleets into the Indian Ocean. The first carried about 27,000 people, more than most European cities held. The commander, Zheng He, was a Muslim from the far south-west of China, captured as a boy and raised at court as a eunuch.',
          'They called at Vietnam, Java, Malacca, Sri Lanka, Calicut, Hormuz, Aden and the Swahili coast. They were on known trade routes with experienced pilots. This was not searching for new land. It was showing the world who was in charge, and collecting ambassadors, gifts and one very famous giraffe.',
          'Mostly they traded and impressed. But there were soldiers on board, and they used them: in Sumatra against a pirate chief, and in Sri Lanka, where they carried off a king.',
          'After 1433 it stopped. The voyages were costly, officials disliked them, and the danger was on the northern land border. Later stories that Zheng He reached America have no good evidence behind them. How big the largest ships were is also argued about. The 440-foot figure from old texts looks too big for a working wooden ship.'
        ],
        pic: 'pics/exploration-giraffe.webp',
        chart: {
          type: 'bar', title: 'People on board (approximate)', unit: 'people',
          x: ['Zheng He, first voyage 1405', 'Magellan 1519', 'Vasco da Gama 1497', 'Columbus 1492'], y: [27000, 270, 170, 90],
          src: [W('Ming_treasure_voyages'), W('Magellan_expedition'), W('Vasco_da_Gama'), W('Voyages_of_Christopher_Columbus')]
        },
        quiz: [
          Q('What was the main aim of Zheng He\'s voyages?', 'Showing China\'s power and gathering tribute', 'Finding America', 'Fishing'),
          Q('How far west did the fleets get?', 'East Africa', 'Brazil', 'Spain'),
          Q('Why did they stop?', 'Cost, politics and danger in the north', 'The ships all sank', 'The sea dried up')
        ],
        src: [W('Ming_treasure_voyages'), W('Zheng_He')]
      },
      {
        id: 'exploration-portugal', title: 'Portugal feels its way round Africa', year: 1415, yearTo: 1511, lat: 38.708, lon: -9.139,
        text: [
          'Small, poor and facing the Atlantic, Portugal wanted the gold it knew came across the Sahara. In 1415 it took Ceuta in Morocco. Prince Henry, later nicknamed the Navigator though he hardly sailed, paid for ship after ship to go a little further south.',
          'The trick was the return trip. Winds along the Sahara coast blow south all year. Sailors learned to swing far out into the Atlantic and catch the westerlies home. That loop is the key to every ocean route that followed.',
          'In 1488 Bartolomeu Dias rounded the southern tip of Africa. In 1498 Vasco da Gama reached Calicut in India, with help from a pilot picked up at Malindi. The local ruler was not impressed with his presents of cloth, hats and honey.',
          'The Portuguese could not outbid the old traders, so they outgunned them. They bombarded Calicut, took Goa in 1510 and Malacca in 1511, and tried to make every ship buy a pass. A shared ocean had become a guarded one.'
        ],
        pic: 'pics/exploration-belem.webp',
        overlay: {
          type: 'lines', label: 'Dias and Vasco da Gama (simplified)', parts: [
            { name: 'Bartolomeu Dias 1487-1488', line: [[-9.14, 38.71], [-17.5, 28], [-18, 14.7], [-1.35, 5.08], [12, -6], [13.4, -15], [14.5, -26.5], [12, -35.5], [22.13, -34.18], [27.5, -33.2]], from: 1487, to: 1488, status: 'approx' },
            { name: 'Vasco da Gama 1497-1498', line: [[-9.14, 38.71], [-17.5, 28], [-23.5, 15], [-18, 2], [-25, -15], [-18, -30], [18, -32.7], [22.13, -34.18], [32, -29], [36.9, -17.9], [39.67, -4.05], [40.12, -3.22], [60, 6], [75.7, 11.4]], from: 1497, to: 1498, status: 'approx' }
          ]
        },
        quiz: [
          Q('How did sailors get home from West Africa against the wind?', 'They swung far out into the Atlantic', 'They rowed', 'They waited for winter'),
          Q('Who first rounded the southern tip of Africa for Europe?', 'Bartolomeu Dias', 'Columbus', 'Henry the Navigator'),
          Q('Where did Vasco da Gama land in India?', 'Calicut', 'Delhi', 'Goa')
        ],
        src: [W('Prince_Henry_the_Navigator'), W('Bartolomeu_Dias'), W('Vasco_da_Gama')]
      },
      {
        id: 'exploration-columbus', title: 'Columbus gets his sums wrong', year: 1492, yearTo: 1507, lat: 24.035, lon: -74.498,
        text: [
          'Educated people in 1492 knew that the Earth was round. The argument was about size. Columbus used wrong figures and put Japan about 2,400 nautical miles west of the Canary Islands. The true distance is over 10,000. The experts who turned him down were right. He was saved by a continent nobody had told them about.',
          'He landed in the Bahamas on 12 October 1492, made four voyages, and insisted until he died that he had reached Asia. That is why people called the islands the West Indies, and their people Indians.',
          'In 1494 Spain and Portugal signed the Treaty of Tordesillas. It drew a line down a map and gave each of them half of the world outside Europe. Brazil stuck out on the Portuguese side, which is why Brazilians speak Portuguese today.',
          'The people who lived on both sides of the line were not asked. What happened to them is told in the part about the Americas.'
        ],
        pic: 'pics/exploration-tordesillas.webp',
        overlay: {
          type: 'lines', label: 'First voyage, and the line of 1494', parts: [
            { name: 'Columbus 1492-1493, outward', line: [[-6.89, 37.23], [-15.5, 28], [-30, 28], [-50, 27], [-65, 25.5], [-74.5, 24.04]], from: 1492, to: 1493, status: 'approx' },
            { name: 'Treaty of Tordesillas line', line: [[-46.6, 60], [-46.6, 30], [-46.6, 0], [-46.6, -30], [-46.6, -55]], from: 1494, to: 1750, status: 'approx' }
          ]
        },
        quiz: [
          Q('What was Columbus wrong about?', 'The size of the Earth', 'The shape of the Earth', 'The date'),
          Q('Why do Brazilians speak Portuguese?', 'Brazil lay on Portugal\'s side of the treaty line', 'Columbus was Portuguese', 'They chose it by vote'),
          Q('What did Columbus think he had found?', 'Asia', 'Atlantis', 'A new continent')
        ],
        src: [W('Christopher_Columbus'), W('Voyages_of_Christopher_Columbus'), W('Treaty_of_Tordesillas'), W('Myth_of_the_flat_Earth')]
      },
      {
        id: 'exploration-magellan', title: 'Round the world, barely', year: 1519, yearTo: 1522, lat: -54, lon: -71,
        text: [
          'In September 1519 five ships and about 270 men left Spain to reach the spice islands by sailing west. The leader was Ferdinand Magellan, a Portuguese captain working for the Spanish king.',
          'He put down a mutiny, lost a ship, and spent over a month threading a maze of icy channels at the bottom of South America, now the Strait of Magellan. Then came 98 days across an ocean he called Pacific, "peaceful". They ate leather and rats. Scurvy, from lack of fresh food, killed man after man.',
          'In the Philippines Magellan took sides in a local quarrel and was killed on Mactan island in April 1521 by the fighters of a chief named Lapulapu. He never went round the world.',
          'Juan Sebastian Elcano, from the Basque Country, brought the last ship, Victoria, home in September 1522 with 18 men on board. They were puzzled that their diary was a day behind the calendar. They had just discovered why we need a date line.'
        ],
        pic: 'pics/exploration-victoria.webp',
        chart: {
          type: 'bar', title: 'What happened to the men', unit: 'men (approximate)',
          x: ['Set out in 1519', 'Turned back early on the San Antonio', 'Held on Cape Verde', 'Sailed home with Elcano'], y: [270, 55, 12, 18],
          src: W('Magellan_expedition')
        },
        overlay: {
          type: 'lines', label: 'Magellan and Elcano 1519-1522 (simplified)', parts: [
            { name: 'Spain to the Pacific', line: [[-6.35, 36.78], [-16.5, 28.3], [-18, 10], [-34, -8], [-43.2, -22.9], [-57, -35.5], [-67.7, -49.3], [-68.4, -52.4], [-71, -53.8], [-75, -52.7]], from: 1519, to: 1520, status: 'approx' },
            { name: 'Across the Pacific', line: [[-75, -52.7], [-78, -35], [-100, -24], [-138, -15], [-160, -2], [-180, 9]], from: 1520, to: 1521, status: 'approx' },
            { name: 'To Guam and the Philippines', line: [[180, 9], [144.8, 13.5], [125.7, 10.7], [123.97, 10.3]], from: 1521, to: 1521, status: 'approx' },
            { name: 'Elcano brings Victoria home', line: [[123.97, 10.3], [118, 8], [115, 5], [125, 4], [127.4, 0.7], [125.1, -9.1], [100, -24], [75, -38], [40, -38], [18, -36], [0, -15], [-18, 5], [-23.5, 15], [-28, 35], [-6.35, 36.78]], from: 1521, to: 1522, status: 'approx' }
          ]
        },
        quiz: [
          Q('Did Magellan sail all the way round the world?', 'No, he was killed in the Philippines', 'Yes, in 1522', 'Yes, twice'),
          Q('Who brought the last ship home?', 'Elcano', 'Drake', 'Vespucci'),
          Q('About how many of the 270 arrived on the Victoria?', '18', '180', '5'),
          Q('What was odd about their diary?', 'It was one day behind', 'It was in code', 'It was blank')
        ],
        src: [W('Magellan_expedition'), W('Juan_Sebasti%C3%A1n_Elcano'), W('Battle_of_Mactan')]
      },
      {
        id: 'exploration-silver', title: 'A mountain of silver ties up the globe', year: 1545, yearTo: 1815, lat: -19.589, lon: -65.753,
        text: [
          'In 1545 a mountain full of silver was found at Potosi, over 13,000 feet up in today\'s Bolivia. Within decades one of the largest cities in the Americas stood at its foot. Indigenous villages had to send men to work in the mines, and later enslaved Africans were brought too. Many never came home.',
          'Where did the silver go? Partly to Spain, which spent it on wars. A great deal went to China, whose taxes were paid in silver and whose silk and porcelain everyone wanted.',
          'From 1565 to 1815 the Manila galleons crossed the Pacific between Acapulco in Mexico and Manila. Silver went west; silk, spices and china came back. For the first time goods moved regularly all the way round the Earth. Many historians call this the real start of a world economy.',
          'In this period American mines gave most of the world\'s silver, about four fifths by one estimate. A coin struck in Bolivia could end up in a shop in Beijing.'
        ],
        pic: 'pics/exploration-potosi.webp',
        overlay: {
          type: 'lines', label: 'The silver road (simplified)', parts: [
            { name: 'Potosi to Lima and Panama', line: [[-65.75, -19.59], [-70.3, -18.48], [-77.04, -12.06], [-81.2, -4.5], [-79.53, 8.98]], from: 1550, to: 1780, status: 'approx' },
            { name: 'Treasure fleet to Spain', line: [[-79.65, 9.55], [-75.53, 10.42], [-82.36, 23.14], [-78, 29], [-50, 38], [-28, 38.5], [-6.35, 36.78]], from: 1550, to: 1780, status: 'approx' },
            { name: 'Manila galleon, westward', line: [[-99.89, 16.86], [-130, 13], [-180, 13]], from: 1565, to: 1815, status: 'approx' },
            { name: 'Manila galleon, into Manila', line: [[180, 13], [144.8, 13.5], [124.5, 12.7], [120.98, 14.6]], from: 1565, to: 1815, status: 'approx' },
            { name: 'Manila galleon, return', line: [[120.98, 14.6], [130, 22], [145, 35], [180, 39]], from: 1565, to: 1815, status: 'approx' },
            { name: 'Return to Acapulco', line: [[-180, 39], [-150, 40], [-126, 38], [-113, 25], [-99.89, 16.86]], from: 1565, to: 1815, status: 'approx' }
          ]
        },
        quiz: [
          Q('Where is Potosi?', 'Bolivia', 'Spain', 'The Philippines'),
          Q('Which two ports did the Manila galleons join?', 'Acapulco and Manila', 'Lisbon and Goa', 'Havana and Lima'),
          Q('Why did China want silver?', 'Its taxes were paid in it', 'For swords', 'To build ships')
        ],
        src: [W('Potos%C3%AD'), W('Manila_galleon'), W('Global_silver_trade_from_the_16th_to_19th_centuries')]
      },
      {
        id: 'exploration-companies', title: 'Companies with cannons', year: 1602, yearTo: 1799, lat: -4.583, lon: 129.917,
        text: [
          'Nutmeg once grew in only one place on Earth: the Banda Islands in Indonesia, ten dots you can hardly see on a map. In Europe it was worth many times its price there.',
          'In 1602 Dutch merchants joined up in a single company, the VOC, and let anyone in the country buy shares. It had the right to sign treaties, build forts and wage war. It was a business with an army.',
          'In 1621 the VOC took the Banda Islands by force to own every nutmeg tree. Of perhaps 15,000 people living there, only about a thousand are thought to have stayed on alive. The rest were killed, starved, fled or enslaved. The company ran the islands as plantations with enslaved workers.',
          'England\'s East India Company went the same way in India, from trading post to ruler. After the battle of Plassey in 1757 it was collecting taxes from millions of people. When you read "the British conquered India", the first act was done by a firm with shareholders.'
        ],
        pic: 'pics/exploration-banda.webp',
        quiz: [
          Q('Which spice grew only on the Banda Islands?', 'Nutmeg', 'Salt', 'Vanilla'),
          Q('What was unusual about the VOC?', 'A company that could wage war', 'It was run by monks', 'It sold only cheese'),
          Q('Who started Britain\'s rule in India?', 'A trading company', 'The army of Queen Victoria', 'Captain Cook')
        ],
        src: [W('Dutch_East_India_Company'), W('Banda_Islands'), W('East_India_Company')]
      },
      {
        id: 'exploration-slave-trade', title: 'Twelve and a half million people', year: 1501, yearTo: 1867, lat: 5.083, lon: -1.35,
        text: [
          'Between 1501 and 1867 about 12.5 million Africans were forced onto ships bound for the Americas. Historians know this unusually well, because the traders kept accounts. The figures come from records of more than 35,000 voyages.',
          'Roughly 1.8 million of them died at sea, in chains, in the dark, over weeks or months. The rest were sold, mostly in Brazil and the Caribbean, where sugar worked people to death so fast that planters kept buying more.',
          'Slavery existed before, in Africa as in most of the world. This was different in size and in kind: a person\'s children and grandchildren were property too, and it was justified by skin colour. That idea outlived the trade. African rulers and merchants sold many of the captives. European demand, guns and ships drove it. Some rulers, such as King Afonso of Kongo in the 1520s, begged Portugal to stop.',
          'Look at the years in the chart. The peak was not in the distant past. It was in the 1700s, the age of Mozart and the American Declaration of Independence.'
        ],
        pic: 'pics/exploration-brookes.webp',
        chart: {
          type: 'line', title: 'Africans taken onto slave ships', unit: 'people per 25 years',
          x: ['1501-25', '1526-50', '1551-75', '1576-1600', '1601-25', '1626-50', '1651-75', '1676-1700', '1701-25', '1726-50', '1751-75', '1776-1800', '1801-25', '1826-50', '1851-75'],
          y: [13363, 50762, 61007, 152373, 352844, 315050, 488065, 719675, 1088909, 1471725, 1925315, 2008670, 1876992, 1770978, 225609],
          src: SV
        },
        overlay: {
          type: 'lines', label: 'Main routes of the slave trade (simplified)', parts: [
            { name: 'Angola to Brazil', line: [[13.23, -8.82], [-10, -13], [-38.49, -12.98]], from: 1550, to: 1850, status: 'approx' },
            { name: 'Gulf of Guinea to the Caribbean', line: [[2.08, 6.37], [-1.35, 5.08], [-20, 4], [-45, 10], [-59.62, 13.1], [-76.79, 17.97]], from: 1640, to: 1808, status: 'approx' },
            { name: 'Senegambia to North America', line: [[-17.4, 14.67], [-40, 18], [-65, 26], [-79.93, 32.78]], from: 1670, to: 1808, status: 'approx' },
            { name: 'Europe to Africa with goods', line: [[-2.99, 53.41], [-12, 48], [-18, 28], [-19, 14], [-1.35, 5.08]], from: 1640, to: 1807, status: 'approx' },
            { name: 'Sugar back to Europe', line: [[-76.79, 17.97], [-72, 27], [-40, 42], [-12, 49], [-2.99, 53.41]], from: 1640, to: 1807, status: 'approx' }
          ]
        },
        quiz: [
          Q('About how many Africans were forced onto the ships?', '12.5 million', '125,000', '1 million'),
          Q('Where were most of them taken?', 'Brazil and the Caribbean', 'Canada', 'Europe'),
          Q('Why do historians know the numbers so well?', 'The traders kept records', 'There was a vote', 'They are guessing'),
          Q('When was the trade at its height?', 'The 1700s', 'The 1300s', 'The 1500s')
        ],
        src: [SV, W('Atlantic_slave_trade'), W('Middle_Passage'), 'https://www.rmg.co.uk/stories/maritime-history/history-transatlantic-slave-trade']
      },
      {
        id: 'exploration-resistance', title: 'Who carried them, and who fought back', year: 1526, yearTo: 1888, lat: 18.54, lon: -72.34,
        text: [
          'The chart shows whose flags flew on the ships. Portugal, with Brazil, comes first, then Britain, France and Spain. If your country is on the list, that is worth knowing. Ports such as Lisbon, Liverpool, Nantes and Newport grew on it.',
          'People resisted at every step: on ships, by running away, by keeping their music, gods and languages alive. Escaped people built free towns. Palmares in Brazil held out for most of the 1600s. In Angola Queen Njinga fought and bargained with the Portuguese for decades.',
          'In August 1791 enslaved people in Saint-Domingue, France\'s richest colony, rose up. They beat the French, Spanish and British armies, and in 1804 founded Haiti, the first country born from a slave revolt. France then made Haiti pay 150 million francs for its "lost property". Paying it off took over a century.',
          'Haiti frightened slave owners everywhere. Campaigners, many of them formerly enslaved, such as Olaudah Equiano, turned opinion. Denmark was the first to ban the trade, from 1803. Britain did so in 1807 and others followed. Brazil was the last country in the Americas to end slavery itself, in 1888.'
        ],
        pic: 'pics/exploration-toussaint.webp',
        chart: {
          type: 'bar', title: 'Africans taken, by the flag of the ship, 1501-1866', unit: 'people',
          x: ['Portugal / Brazil', 'Great Britain', 'France', 'Spain / Uruguay', 'Netherlands', 'USA', 'Denmark / Baltic'],
          y: [5848266, 3259441, 1381404, 1061524, 554336, 305326, 111040],
          src: SV
        },
        quiz: [
          Q('Which country was born from a slave revolt?', 'Haiti', 'Cuba', 'Jamaica'),
          Q('Under which flag were most Africans carried?', 'Portugal and Brazil', 'The USA', 'Denmark'),
          Q('What did France demand from Haiti?', 'A huge payment', 'An apology', 'A new king')
        ],
        src: [SV, W('Haitian_Revolution'), W('Nzinga_of_Ndongo_and_Matamba'), W('Palmares_(quilombo)'), W('Abolitionism')]
      },
      {
        id: 'exploration-cook', title: 'Cook, Tupaia and two kinds of map', year: 1768, yearTo: 1779, lat: 19.475, lon: -155.929,
        text: [
          'James Cook, a farm worker\'s son from Yorkshire, was the best mapmaker the British navy had. In three voyages from 1768 he charted New Zealand and Australia\'s east coast, went further south than anyone before, and showed that the giant southern continent on old maps was not there, at least not where they had it. He also kept scurvy off his ships.',
          'In Tahiti a priest and navigator named Tupaia joined him. Tupaia could point the way home from anywhere on the voyage, and with the Englishmen drew a chart of islands spread over a circle some 2,000 miles out. Europeans struggled to read it, because it did not put north at the top and fix distances the way theirs did.',
          'The arrival of his ships had two faces. In Botany Bay in 1770 his men fired on the people who tried to wave them off. Within 18 years Britain had sent a fleet to settle. Disease, land theft and killing followed.',
          'In Hawaii in 1779 a stolen boat led to a fight. Cook tried to take the king hostage, and was killed on the beach at Kealakekua Bay. Some remember a great explorer, others the man who opened the door. He was both.'
        ],
        pic: 'pics/exploration-tupaia-map.webp',
        quiz: [
          Q('Who was Tupaia?', 'A navigator and priest from Raiatea', 'An English sailor', 'King of Hawaii'),
          Q('What did Cook show about the great southern continent?', 'It was not where maps put it', 'It was full of gold', 'It joined Africa'),
          Q('Where did Cook die?', 'Hawaii', 'Botany Bay', 'London')
        ],
        src: [W('James_Cook'), W('Tupaia_(navigator)'), W('First_voyage_of_James_Cook')]
      },
      {
        id: 'exploration-measuring', title: 'A clock and a chain measure the world', year: 1714, yearTo: 1871, lat: 51.477, lon: 0.001,
        text: [
          'You can find how far north you are from the Sun or the Pole Star. East and west is harder, because the sky looks the same an hour later. Ships ran onto rocks because of it. In 1714 Britain offered a fortune to anyone who solved it.',
          'John Harrison, a carpenter who taught himself clock-making, cracked it with a watch. If you know the time at home and can see when it is noon where you are, the difference tells you how far round the globe you have gone: one hour is 15 degrees. His H4 of 1761 lost only seconds on an Atlantic crossing.',
          'On land, teams measured one line with great care and then worked outwards in triangles, angle by angle. France did it first. In India the survey ran from 1802 to 1871, with half-ton instruments carried through jungles.',
          'It was Indian and British surveyors together who worked out, from over a hundred miles away, that a peak on the Nepal border was the highest on Earth. The sums were done by Radhanath Sikdar. The mountain got the name of the boss, George Everest, who had objected to it.'
        ],
        pic: 'pics/exploration-h4.webp',
        chart: {
          type: 'timeline', title: 'Pinning the planet down', unit: 'year',
          x: ['Longitude prize', 'Harrison\'s H4', 'India survey starts', 'Everest found highest', 'India survey ends', 'Greenwich agreed as zero'],
          y: [1714, 1761, 1802, 1852, 1871, 1884],
          src: [W('Great_Trigonometrical_Survey'), W('Marine_chronometer')]
        },
        quiz: [
          Q('What did sailors need to work out longitude?', 'A very accurate clock', 'A better anchor', 'A tall mast'),
          Q('One hour of time difference equals how many degrees?', '15', '1', '90'),
          Q('Who did the sums for Mount Everest?', 'Radhanath Sikdar', 'James Cook', 'John Harrison')
        ],
        src: [W('Longitude_by_chronometer'), W('John_Harrison'), W('Marine_chronometer'), W('Great_Trigonometrical_Survey'), W('Radhanath_Sikdar')]
      },
      {
        id: 'exploration-africa', title: 'Carving up Africa', year: 1870, yearTo: 1914, lat: 52.512, lon: 13.383,
        text: [
          'As late as the 1870s Europeans held only about a tenth of Africa, nearly all of it on the coast. Malaria kept them there. Then quinine, steamboats and machine guns changed the odds.',
          'In the winter of 1884-1885 fourteen countries met in Berlin to agree rules for claiming African land. No African state was invited. The sultan of Zanzibar asked to send someone and was turned down. The conference did not draw all the borders, as people often say, but it fired the starting gun.',
          'By 1914 nearly all of Africa was under European rule. Ethiopia kept its freedom by beating Italy at Adwa in 1896, and Liberia was the other exception. King Leopold of Belgium took the Congo as his own property. Forced rubber collecting there, with hostage-taking and mutilation, cost a huge number of lives. Millions is the usual estimate, and nobody counted.',
          'Many of today\'s straight African borders were ruled on maps by people who had never been there. They cut through some peoples and locked rivals together. Keep them in mind when you reach the Cold War part.'
        ],
        pic: 'pics/exploration-berlin-conference.webp',
        chart: {
          type: 'bar', title: 'Share of Africa under European control (approximate)', unit: 'percent',
          x: ['Europe, 1870s', 'Europe, 1914', 'Still free, 1914'], y: [10, 90, 10],
          src: W('Scramble_for_Africa')
        },
        quiz: [
          Q('Who was not invited to the Berlin Conference?', 'Any African state', 'Germany', 'Portugal'),
          Q('Which country beat an invading European army at Adwa?', 'Ethiopia', 'Egypt', 'Nigeria'),
          Q('What helped Europeans move inland after 1870?', 'Quinine, steamboats and machine guns', 'Camels', 'Aeroplanes')
        ],
        src: [W('Scramble_for_Africa'), W('Berlin_Conference'), W('Battle_of_Adwa'), W('Congo_Free_State')]
      },
      {
        id: 'exploration-maps', title: 'How they pictured the world', year: 1502, yearTo: 1569, lat: 48.284, lon: 6.949,
        text: [
          'New maps were state secrets. In 1502 an Italian agent, Alberto Cantino, smuggled a copy of Portugal\'s master chart out of Lisbon for his duke. You can still see Brazil with parrots on it.',
          'In 1507 Martin Waldseemuller, in a small town in the Vosges, printed a huge wall map. He wrote a new name on the southern land, America, after Amerigo Vespucci, who had argued it was a new continent. He seems to have changed his mind later and left the name off. Too late. One copy survives. The Library of Congress bought it for 10 million dollars.',
          'In 1569 Gerardus Mercator solved a sailor\'s problem. On his map a steady compass course is a straight line. To do that he had to stretch everything more and more towards the poles. Greenland looks as big as Africa. Africa is 14 times bigger.',
          'It is a brilliant chart and a poor picture of the world. Hung in classrooms for a century, it made Europe and North America look huge and the tropics small. No flat map can be right about everything, because you cannot flatten an orange peel without tearing it. On a Marshall Islands stick chart there is hardly any land at all: the sticks show how the waves bend. Ask of every map: what is it for?'
        ],
        pic: 'pics/exploration-waldseemuller.webp',
        chart: {
          type: 'bar', title: 'Real size: what Mercator hides', unit: 'million square miles',
          x: ['Africa', 'South America', 'Greenland'], y: [11.7, 6.9, 0.84],
          src: W('Mercator_projection')
        },
        quiz: [
          Q('How many times bigger than Greenland is Africa?', '14', '2', 'They are the same'),
          Q('What is Mercator\'s map good for?', 'Steering a steady course', 'Comparing sizes of countries', 'Measuring mountains'),
          Q('Who put the name America on a map?', 'Martin Waldseemuller', 'Columbus', 'George Washington'),
          Q('What do the sticks show on a Marshall Islands chart?', 'Ocean swells', 'Roads', 'Borders')
        ],
        src: [W('Cantino_planisphere'), W('Waldseem%C3%BCller_map'), W('Mercator_projection'), W('Mercator_1569_world_map'), W('Marshall_Islands_stick_chart')]
      }
    ],
    places: [
      P('Nuku\'alofa area (Lapita landfall)', 'Nukuleka, Tonga', -21.14, -175.13, -900, -400, 'approx', 'One of the oldest known Lapita sites in Polynesia.'),
      P('Nan Madol', 'Pohnpei, Micronesia', 6.842, 158.332, 1180, 1628),
      P('Havai\'i (Raiatea)', 'Raiatea, French Polynesia', -16.82, -151.44, 1000, 1800, 'traditional', 'Remembered across Polynesia as a sacred homeland.'),
      P('Otaheite', 'Tahiti, French Polynesia', -17.667, -149.467, 1000, 1880),
      P('Rapa Nui', 'Easter Island, Chile', -27.12, -109.35, 1200, 1888),
      P('Owhyhee', 'Hawaii, USA', 19.59, -155.435, 1000, 1898),
      P('Wairau Bar', 'Marlborough, New Zealand', -41.53, 174.09, 1280, 1400),
      P('Kealakekua Bay', 'Hawaii, USA', 19.475, -155.929, 1779, 1779),
      P('Longjiang shipyard', 'Nanjing, China', 32.061, 118.779, 1403, 1433),
      P('Sagres', 'Sagres, Portugal', 37.006, -8.939, 1443, 1460),
      P('Ceuta', 'Ceuta, Spain', 35.887, -5.3, 1415, 1914),
      P('Cape Bojador', 'Western Sahara', 26.127, -14.499, 1434, 1914),
      P('Lisbon', 'Lisbon, Portugal', 38.708, -9.139, 1415, 1914),
      P('Sao Jorge da Mina', 'Elmina, Ghana', 5.083, -1.35, 1482, 1872),
      P('Goree', 'Goree Island, Dakar, Senegal', 14.667, -17.398, 1444, 1848),
      P('Whydah', 'Ouidah, Benin', 6.367, 2.083, 1670, 1892),
      P('Benin City (Edo)', 'Benin City, Nigeria', 6.317, 5.6, 1200, 1897),
      P('Mbanza Kongo (Sao Salvador)', 'Mbanza Kongo, Angola', -6.267, 14.25, 1390, 1914),
      P('Sao Paulo de Loanda', 'Luanda, Angola', -8.815, 13.23, 1575, 1914),
      P('Cape of Good Hope', 'South Africa', -34.358, 18.472, 1488, 1914),
      P('Mossel Bay', 'Mossel Bay, South Africa', -34.183, 22.133, 1488, 1601),
      P('Kaapstad', 'Cape Town, South Africa', -33.925, 18.424, 1652, 1914),
      P('Calicut', 'Kozhikode, India', 11.248, 75.78, 1498, 1792),
      P('Goa', 'Old Goa, India', 15.503, 73.912, 1510, 1843),
      P('Bombay', 'Mumbai, India', 19.076, 72.877, 1534, 1914),
      P('Calcutta', 'Kolkata, India', 22.567, 88.37, 1690, 1914),
      P('Malacca', 'Malacca, Malaysia', 2.189, 102.251, 1400, 1824),
      P('Batavia', 'Jakarta, Indonesia', -6.135, 106.813, 1619, 1914),
      P('Ternate (Spice Islands)', 'Ternate, Indonesia', 0.79, 127.38, 1450, 1914),
      P('Banda Neira', 'Banda Islands, Indonesia', -4.525, 129.9, 1512, 1810),
      P('Macao', 'Macau, China', 22.19, 113.538, 1557, 1914),
      P('Manila', 'Manila, Philippines', 14.596, 120.977, 1571, 1914),
      P('Mactan', 'Cebu, Philippines', 10.3, 123.967, 1521, 1521),
      P('Palos', 'Palos de la Frontera, Spain', 37.228, -6.893, 1492, 1500),
      P('Sanlucar', 'Sanlucar de Barrameda, Spain', 36.779, -6.354, 1498, 1717),
      P('Tordesillas', 'Tordesillas, Spain', 41.5, -5.0, 1494, 1494),
      P('Guanahani', 'San Salvador, Bahamas', 24.035, -74.498, 1492, 1492, 'disputed', 'Most scholars pick San Salvador as the landfall of 1492; a few other islands are argued for.'),
      P('Havana', 'Havana, Cuba', 23.137, -82.359, 1519, 1898),
      P('Veracruz', 'Veracruz, Mexico', 19.19, -96.153, 1519, 1821),
      P('Acapulco', 'Acapulco, Mexico', 16.863, -99.887, 1565, 1815),
      P('Cartagena de Indias', 'Cartagena, Colombia', 10.424, -75.525, 1533, 1821),
      P('Ciudad de los Reyes', 'Lima, Peru', -12.06, -77.037, 1535, 1821),
      P('Potosi', 'Potosi, Bolivia', -19.589, -65.753, 1545, 1825),
      P('Salvador da Bahia', 'Salvador, Brazil', -12.983, -38.493, 1549, 1888),
      P('Strait of Magellan', 'Chile', -53.8, -71, 1520, 1914),
      P('Bridgetown', 'Bridgetown, Barbados', 13.098, -59.617, 1628, 1834),
      P('Kingston', 'Kingston, Jamaica', 17.971, -76.793, 1692, 1834),
      P('Cap-Francais', 'Cap-Haitien, Haiti', 19.76, -72.2, 1711, 1804),
      P('Charles Town', 'Charleston, South Carolina, USA', 32.783, -79.932, 1670, 1865),
      P('Jamestown', 'Virginia, USA', 37.209, -76.778, 1607, 1699),
      P('New Amsterdam', 'New York, USA', 40.713, -74.006, 1624, 1664),
      P('Quebec', 'Quebec City, Canada', 46.816, -71.224, 1608, 1763),
      P('Botany Bay', 'Sydney, Australia', -33.983, 151.183, 1770, 1788),
      P('Amsterdam', 'Amsterdam, Netherlands', 52.367, 4.883, 1602, 1799),
      P('Liverpool', 'Liverpool, England', 53.407, -2.992, 1700, 1807)
    ]
  });
})();
