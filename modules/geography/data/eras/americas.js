/* GEOGRAPHY textbook era: the Americas before and after contact. Own words; sources in src. */
(function () {
  const W = t => 'https://en.wikipedia.org/wiki/' + t;
  const P = (name, modern, lat, lon, from, to, status, note) => ({ name, modern, lat, lon, from, to, status: status || 'certain', ...(note ? { note } : {}) });
  const Q = (q, a, ...wrong) => ({ q, a, wrong });

  GEO.put('eras/americas', {
    id: 'americas', name: 'The Americas, before and after 1492', from: -3500, to: 1680,
    view: { lat: 8, lon: -82, zoom: 2.6 },
    intro: 'People had lived in the Americas for well over ten thousand years before a Spanish ship turned up. They bred maize from a grass, ran roads over the Andes without wheels, wrote books, and built a city on a lake bigger than London. Then came 1492. This part covers both halves of the story.',
    pages: [
      {
        id: 'americas-caral', title: 'Peru\'s pyramids, as old as Egypt\'s', year: -2600, yearTo: -1800, lat: -10.894, lon: -77.52,
        text: [
          'In a dry valley north of Lima stands Caral, a city of stone platforms and sunken round plazas. People were building here around 2600 BC, about when the Great Pyramid was going up in Egypt. Neither knew the other existed.',
          'This early Andean culture, from about 3500 to 1800 BC, did things its own way. It had no pottery at all. It grew a lot of cotton, which made nets for the fishing towns on the coast, and fish came back inland in exchange.',
          'One find from Caral is a bundle of knotted string. Its diggers think it is an early quipu, the knot records the Incas were still using four thousand years later. Not everyone is sure.',
          'Further north, people in Mexico had already spent thousands of years turning a scrappy grass called teosinte into maize. Every corn chip starts there.'
        ],
        pic: 'pics/americas-caral.webp',
        chart: {
          type: 'timeline', title: 'First big cities, side by side (about when)', unit: 'year',
          x: ['Uruk, Iraq', 'Caral, Peru', 'Mohenjo-daro, Pakistan', 'San Lorenzo, Mexico', 'Yinxu, China'],
          y: [-3300, -2600, -2500, -1400, -1250],
          src: W('Norte_Chico_civilization')
        },
        quiz: [
          Q('Caral was built at about the same time as...', 'the Great Pyramid of Egypt', 'the Taj Mahal', 'the Eiffel Tower'),
          Q('What did this culture do without?', 'Pottery', 'Cotton', 'Fish'),
          Q('Maize was bred from...', 'a wild grass in Mexico', 'wheat', 'a Peruvian potato')
        ],
        src: [W('Caral'), W('Norte_Chico_civilization'), W('Maize')]
      },
      {
        id: 'americas-olmec', title: 'The giant heads of the Gulf coast', year: -1400, yearTo: -400, lat: 17.733, lon: -94.8,
        text: [
          'In the hot, wet lowlands of Mexico\'s Gulf coast, the Olmecs built the region\'s first great centres, San Lorenzo and then La Venta. What grabs you is the faces. Seventeen colossal stone heads are known, up to 11 feet tall, each one different, each in a kind of helmet. They are probably portraits of rulers.',
          'The heaviest finished ones weigh over 25 tons. The stone came from mountains dozens of miles away. There were no wheels or oxen. Rafts and a great many people are the best guess.',
          'Later Mexican cultures shared many ideas we first see here or nearby: a ritual ball game, a long calendar, jaguar gods. Whether the Olmecs were the "mother culture" or one sister among several is still argued over.',
          'We do not know what they called themselves. "Olmec" is an Aztec word for "rubber people", used much later for whoever lived there.'
        ],
        pic: 'pics/americas-olmec-head.webp',
        quiz: [
          Q('What are the Olmecs best known for?', 'Colossal stone heads', 'Long ships', 'Paper money'),
          Q('On which coast did they live?', 'Mexico\'s Gulf coast', 'The coast of Chile', 'Alaska'),
          Q('What does "Olmec" mean?', 'Rubber people', 'Stone giants', 'Sun kings')
        ],
        src: [W('Olmecs'), W('Olmec_colossal_heads'), W('San_Lorenzo_Tenochtitl%C3%A1n'), W('La_Venta')]
      },
      {
        id: 'americas-teotihuacan', title: 'The city where gods were made', year: 100, yearTo: 550, lat: 19.692, lon: -98.844,
        text: [
          'Twenty-five miles from Mexico City you can walk down a wide, dead-straight avenue between pyramids. This is Teotihuacan. Around the year 400 it was the largest city in the Americas and one of the largest in the world.',
          'Most of its people lived in solid apartment compounds, many with painted walls. Neighbourhoods of foreigners from Oaxaca and the Gulf coast kept their own customs there. It looks like a city that planned for everyone, and archaeologists argue about whether it even had a single king.',
          'Its power reached far. In 378 Teotihuacan warriors, or allies of theirs, turned up in the Maya city of Tikal, more than 600 miles away, and a new ruling family took over.',
          'Around 550 the main buildings were burned, perhaps by the city\'s own people. Centuries later the Aztecs found the ruins, were stunned, and gave it the name we use: the place where the gods were created.'
        ],
        pic: 'pics/americas-teotihuacan.webp',
        quiz: [
          Q('Who gave Teotihuacan its name?', 'The Aztecs, centuries after it fell', 'Its own founder', 'Spanish priests'),
          Q('Where did most people there live?', 'In apartment compounds', 'In caves', 'On boats'),
          Q('Which modern city is it close to?', 'Mexico City', 'Lima', 'Havana')
        ],
        src: [W('Teotihuacan'), W('Tikal')]
      },
      {
        id: 'americas-maya', title: 'The Maya, who wrote it down', year: 250, yearTo: 900, lat: 17.222, lon: -89.624,
        text: [
          'The Maya never had one emperor. They had dozens of rival cities in the forests of Guatemala, Belize, Honduras and southern Mexico, with Tikal and Calakmul as the two giants that everyone else had to choose between.',
          'They also had the only writing in the Americas that could record any sentence, and we can now read most of it. The stones turn out to be about births, wars, weddings and grudges, dated to the day. Their number system had a sign for zero.',
          'Between about 750 and 900 the great southern cities stopped carving and emptied. Long droughts, endless wars and worn-out farmland all have good evidence behind them. Most scholars now see a mix.',
          'The Maya did not disappear. Cities in Yucatan such as Chichen Itza flourished afterwards, the last independent Maya kingdom held out until 1697, and millions of people speak Maya languages today.'
        ],
        pic: 'pics/americas-tikal.webp',
        chart: {
          type: 'timeline', title: 'The long Maya story', unit: 'year',
          x: ['Oldest known writing', 'Copan\'s kings begin', 'Last king at Copan', 'Southern cities empty', 'Chichen Itza fades', 'Last free kingdom falls'],
          y: [-300, 426, 822, 900, 1200, 1697],
          src: W('Classic_Maya_collapse')
        },
        quiz: [
          Q('What happened to the Maya people?', 'Millions still live there today', 'They all vanished', 'They moved to Peru'),
          Q('What was special about Maya writing?', 'It could record any sentence', 'It used only numbers', 'It was borrowed from Spain'),
          Q('Which two cities were the great rivals?', 'Tikal and Calakmul', 'Cusco and Quito', 'Cahokia and Chaco')
        ],
        src: [W('Maya_civilization'), W('Maya_script'), W('Classic_Maya_collapse'), W('Cop%C3%A1n'), W('Tikal'), W('Chichen_Itza')]
      },
      {
        id: 'americas-pueblo', title: 'Great houses in the desert', year: 850, yearTo: 1300, lat: 36.061, lon: -107.962,
        text: [
          'In a canyon in New Mexico, where it hardly rains, people raised buildings four storeys high. Pueblo Bonito in Chaco Canyon had at least 650 rooms. Nothing larger went up in what is now the United States until the 1800s. The roof beams, well over a hundred thousand of them, were carried on foot from forests up to 60 miles away.',
          'Straight roads led to other great houses. Macaw feathers and cacao came from Mexico, turquoise went the other way. Some walls line up with the Sun and Moon at turning points of the year.',
          'After about 1130 a long drought hit and Chaco emptied. Further north, at Mesa Verde, families built whole villages into cliff alcoves, and by 1300 they had moved on as well.',
          'Moved, not vanished. Their descendants are the Hopi, Zuni, Acoma, Taos and other Pueblo peoples. Acoma and Taos have been lived in for around a thousand years. They are among the oldest towns in the United States.'
        ],
        pic: 'pics/americas-cliff-palace.webp',
        quiz: [
          Q('What is Pueblo Bonito?', 'A great house with at least 650 rooms', 'A Spanish fort', 'A river'),
          Q('Who are the descendants of the Chaco builders?', 'The Pueblo peoples of today', 'Nobody knows them', 'The Aztecs'),
          Q('What likely pushed people away?', 'A long drought', 'A volcano', 'Vikings')
        ],
        src: [W('Ancestral_Puebloans'), W('Chaco_Culture_National_Historical_Park'), W('Mesa_Verde_National_Park'), W('Taos_Pueblo'), W('Acoma_Pueblo')]
      },
      {
        id: 'americas-cahokia', title: 'A city across from St. Louis', year: 1050, yearTo: 1350, lat: 38.654, lon: -90.064,
        text: [
          'Most Americans have never been told about the biggest old city north of Mexico. Cahokia stood on the Illinois side of the Mississippi, opposite today\'s St. Louis. Around 1100 it had perhaps 15,000 to 20,000 people, about as many as London had then by many estimates.',
          'Its builders carried earth in baskets, millions of loads, to make about 120 mounds. The largest, Monks Mound, is 100 feet high with a base roughly as big as that of the Great Pyramid. A ruler\'s house stood on top. Nearby, circles of posts marked the sunrise at key dates.',
          'Cahokia was the centre of a way of life, called Mississippian, that spread from Wisconsin to Florida: maize fields, plazas, flat-topped mounds and chiefs.',
          'By 1350 it was nearly empty. Floods, drought, politics and cut-down woods have all been suggested. No single cause is proven. The later Osage, Omaha and others may include its descendants.'
        ],
        pic: 'pics/americas-monks-mound.webp',
        chart: {
          type: 'bar', title: 'How big was Monks Mound?', unit: 'feet',
          x: ['Length', 'Width', 'Height'], y: [955, 775, 100],
          src: W('Monks_Mound')
        },
        quiz: [
          Q('Cahokia stood near which modern city?', 'St. Louis', 'Miami', 'Seattle'),
          Q('What were the mounds made of?', 'Earth carried in baskets', 'Cut granite', 'Adobe bricks from Mexico'),
          Q('Which river did it stand beside?', 'The Mississippi', 'The Amazon', 'The Hudson')
        ],
        src: [W('Cahokia'), W('Monks_Mound'), W('Mississippian_culture')]
      },
      {
        id: 'americas-inca', title: 'An empire held together with string', year: 1438, yearTo: 1533, lat: -13.517, lon: -71.979,
        text: [
          'In under a hundred years a small kingdom around Cusco became the largest empire the Americas had seen. It ran down the Andes from Colombia to Chile, with about 12 million people. They called it Tawantinsuyu, the four parts together.',
          'It had no wheels for transport, no iron, no money and no alphabet. What it had was organisation. Some 25,000 miles of road crossed the mountains, with grass rope bridges over the gorges, storehouses, and relay runners who passed on messages and fresh fish.',
          'Records were kept on quipus, bundles of coloured cords with knots for numbers. We can read the counts. Some cords may hold stories or names, and nobody has fully cracked those.',
          'People paid tax in work: building, farming, weaving or fighting. In return the state fed them from its stores. Machu Picchu, a royal estate built about 1450, is the famous corner of it. The Spanish never mention finding it.'
        ],
        pic: 'pics/americas-machu-picchu.webp',
        overlay: {
          type: 'lines', label: 'The two main Inca roads (simplified)', parts: [
            { name: 'Mountain road', line: [[-77.28, 1.21], [-78.51, -0.22], [-79.0, -2.9], [-78.52, -7.16], [-77.18, -9.59], [-75.2, -12.07], [-71.98, -13.52], [-68.67, -16.56], [-66.8, -19.6], [-65.3, -24.2], [-68.8, -32.9], [-70.65, -33.44]], from: 1470, to: 1533, status: 'approx' },
            { name: 'Coast road', line: [[-80.45, -3.57], [-79.6, -6.8], [-79.08, -8.11], [-76.91, -12.25], [-75.13, -14.7], [-71.5, -17.2], [-70.3, -23.5], [-70.65, -33.44]], from: 1470, to: 1533, status: 'approx' }
          ]
        },
        quiz: [
          Q('What did quipus record with?', 'Knots in cords', 'Ink on bark', 'Marks in clay'),
          Q('How did people pay tax?', 'With work', 'With silver coins', 'With shells'),
          Q('What was the Inca capital?', 'Cusco', 'Lima', 'Machu Picchu')
        ],
        src: [W('Inca_Empire'), W('Inca_road_system'), W('Quipu'), W('Machu_Picchu')]
      },
      {
        id: 'americas-aztec', title: 'The city on the lake', year: 1325, yearTo: 1519, lat: 19.435, lon: -99.131,
        text: [
          'The Mexica, whom we call Aztecs, arrived late in the Valley of Mexico and got the worst spot, a swampy island. The story says their god had told them to look for an eagle on a cactus. It is still on Mexico\'s flag.',
          'They turned the swamp into an advantage. They built chinampas, rich garden plots raised from the lake bed, and long causeways to the shore. By 1500 Tenochtitlan may have had 200,000 people. Cortes wrote that its market drew 60,000 buyers and sellers a day. A later Spanish source cut that to 20,000.',
          'From 1428 the Mexica and two partner cities forced hundreds of towns to pay tribute in cloth, cacao, feathers and gold. They sacrificed captives to their gods. Digs have confirmed it, though the huge numbers in Spanish accounts are doubted.',
          'All this made enemies, and those enemies will matter on the next page but one. The lake is now mostly drained. Mexico City sits on top of it, and sinks a little every year.'
        ],
        pic: 'pics/americas-tenochtitlan.webp',
        chart: {
          type: 'bar', title: 'City sizes around 1500 (estimates)', unit: 'people',
          x: ['Tenochtitlan', 'Lisbon', 'London'], y: [200000, 55000, 50000],
          src: [W('Tenochtitlan'), W('List_of_largest_European_cities_in_history')]
        },
        quiz: [
          Q('What were chinampas?', 'Garden plots in the lake', 'Warrior clubs', 'Tax records'),
          Q('What lies on top of Tenochtitlan today?', 'Mexico City', 'A jungle', 'Cancun'),
          Q('Which sign told the Mexica where to settle?', 'An eagle on a cactus', 'A falling star', 'A white horse')
        ],
        src: [W('Aztec_Empire'), W('Tenochtitlan'), W('Chinampa')]
      },
      {
        id: 'americas-taino', title: 'The first people Columbus met', year: 1492, yearTo: 1550, lat: 18.297, lon: -66.782,
        text: [
          'The people who walked down to the beach in October 1492 were Taino. They lived across the Bahamas, Cuba, Jamaica, Hispaniola and Puerto Rico, in villages with round houses, a plaza and a ball court, and farmed cassava on raised mounds.',
          'You use their words: hammock, canoe, hurricane, barbecue, tobacco, savanna.',
          'Columbus noted how friendly they were, and in the same breath how easy they would be to rule. Within a few years the Spanish forced them to dig for gold. Hunger, overwork, violence and, from 1518, smallpox killed most of them. Nobody knows how many there had been. Estimates for Hispaniola alone run from about a hundred thousand to over a million.',
          'A Spanish priest, Bartolome de las Casas, saw it and spent his life protesting to the king. He got new laws passed in 1542. Textbooks used to say the Taino died out. Their descendants in the Caribbean, backed by DNA studies, say otherwise.'
        ],
        pic: 'pics/americas-caguana.webp',
        quiz: [
          Q('Which of these is a Taino word?', 'Hammock', 'Umbrella', 'Chocolate'),
          Q('Who protested at how they were treated?', 'Bartolome de las Casas', 'Amerigo Vespucci', 'Marco Polo'),
          Q('Did the Taino completely disappear?', 'No, they have descendants today', 'Yes, by 1500', 'Yes, they sailed away')
        ],
        src: [W('Ta%C3%ADno'), W('Bartolom%C3%A9_de_las_Casas'), W('Voyages_of_Christopher_Columbus')]
      },
      {
        id: 'americas-conquest', title: 'How a few hundred men took two empires (they did not)', year: 1519, yearTo: 1572, lat: 19.315, lon: -98.236,
        text: [
          'The old story has Cortes toppling the Aztecs with 500 soldiers. Count again. The people of Tlaxcala, long at war with the Mexica, joined him, and others followed. By the final siege in 1521 most of "his" army was Indigenous, tens of thousands strong.',
          'Then came an ally no one had called. Smallpox hit Tenochtitlan in 1520 and killed the new ruler, Cuitlahuac, along with a huge part of the city. It fell on 13 August 1521.',
          'Peru was similar. Disease had probably killed the Inca ruler before any Spaniard arrived, and his sons fought a civil war over the throne. In November 1532, at Cajamarca, Francisco Pizarro with fewer than 200 men ambushed the winner, Atahualpa, killed thousands of his unarmed followers, took a room full of gold as ransom, and executed him anyway.',
          'Steel and horses mattered. Local enemies, epidemics and bad timing mattered more. And it was slower than it sounds: the last Inca holdout fell in 1572, the last Maya one in 1697, and the Mapuche of southern Chile kept their freedom until the 1880s.'
        ],
        pic: 'pics/americas-tlaxcala.webp',
        overlay: {
          type: 'lines', label: 'Cortes 1519-1521 and Pizarro 1531-1533 (simplified)', parts: [
            { name: 'Cortes to Tenochtitlan', line: [[-82.37, 23.14], [-86.95, 20.5], [-92.6, 18.6], [-96.13, 19.2], [-96.4, 19.45], [-98.24, 19.32], [-98.31, 19.06], [-99.13, 19.43]], from: 1519, to: 1521, status: 'approx' },
            { name: 'Pizarro to Cusco', line: [[-79.53, 8.98], [-80.0, 0.9], [-80.45, -3.57], [-80.7, -4.9], [-78.52, -7.16], [-75.7, -11.8], [-71.98, -13.52]], from: 1531, to: 1533, status: 'approx' }
          ]
        },
        quiz: [
          Q('Who made up most of Cortes\'s army at the end?', 'Indigenous allies such as the Tlaxcalans', 'French knights', 'Pirates'),
          Q('Which disease struck Tenochtitlan in 1520?', 'Smallpox', 'Malaria', 'Scurvy'),
          Q('Where was Atahualpa captured?', 'Cajamarca', 'Cusco', 'Quito')
        ],
        src: [W('Spanish_conquest_of_the_Aztec_Empire'), W('Battle_of_Cajamarca'), W('Classic_Maya_collapse'), W('Mapuche')]
      },
      {
        id: 'americas-exchange', title: 'The great swap, and its price', year: 1493, yearTo: 1650, lat: 18.462, lon: -69.936,
        text: [
          'After 1492 two worlds that had been apart for over ten thousand years were stirred together. Maize, potatoes, tomatoes, chillies, cacao, peanuts and tobacco went out. Wheat, sugar, horses, cattle, pigs and coffee came in. Think about it: Italy had no tomatoes, India no chillies, Ireland no potatoes, and the Plains peoples no horses.',
          'Germs travelled too, nearly all one way. Smallpox, measles and flu struck people whose bodies had never met them. War, forced labour and hunger made each outbreak worse. In many regions nine out of ten people were gone within about 150 years.',
          'How many lived here in 1492? Guesses run from 8 million to 112 million. Many scholars settle near 50 million. The chart shows one careful and much-quoted count, by William Denevan. A genetic study from 2020 suggests that some Caribbean figures are far too high. The total is uncertain. The catastrophe is not.',
          'One outbreak in Mexico, called cocoliztli, killed 5 to 15 million people from 1545. Researchers found traces of a kind of salmonella in the graves, but the debate goes on.'
        ],
        pic: 'pics/americas-exchange.webp',
        chart: {
          type: 'bar', title: 'People in the Americas in 1492: one estimate (Denevan, 1992)', unit: 'million people',
          x: ['Mexico', 'Andes', 'Lowland South America', 'Central America', 'USA and Canada', 'Caribbean'],
          y: [17.2, 15.7, 8.6, 5.6, 3.8, 3],
          src: W('Population_history_of_the_Indigenous_peoples_of_the_Americas')
        },
        quiz: [
          Q('Which food came from the Americas?', 'Tomatoes', 'Wheat', 'Coffee'),
          Q('What did most of the killing?', 'Epidemics, made worse by war and forced labour', 'Earthquakes', 'Volcanoes'),
          Q('How sure are we of the population in 1492?', 'Not very: estimates run from 8 to 112 million', 'Exactly sure', 'There was a census')
        ],
        src: [W('Columbian_exchange'), W('Population_history_of_the_Indigenous_peoples_of_the_Americas'), W('Cocoliztli_epidemics')]
      },
      {
        id: 'americas-survival', title: 'Not the end: leagues and revolts', year: 1450, yearTo: 1680, lat: 36.439, lon: -105.542,
        text: [
          'In what is now New York State five nations that had been killing each other agreed to stop. The Mohawk, Oneida, Onondaga, Cayuga and Seneca formed the Haudenosaunee, or Iroquois, league with a council and rules for choosing and removing chiefs. Women of the clans picked the leaders. Many scholars date it to about 1450. Tradition, and an eclipse in the story, suggest 1142. It still meets today.',
          'For two centuries French, Dutch and English colonists had to bargain with them.',
          'In New Mexico, Spanish priests whipped Pueblo people for holding their own ceremonies. In August 1680 a leader named Po\'pay sent runners to the towns with knotted cords. Each day they untied one knot. On the day the cords ran out, the towns rose together.',
          'About 400 Spaniards died, the rest fled, and the Pueblos governed themselves for twelve years. When Spain came back it trod more softly. The dances are still danced, and that is a large part of the reason.'
        ],
        pic: 'pics/americas-taos.webp',
        quiz: [
          Q('How did the Pueblo towns agree on the day to rise?', 'By untying knots in a cord', 'By church bells', 'By letters'),
          Q('Who chose the leaders among the Haudenosaunee?', 'Clan women', 'The king of France', 'Priests'),
          Q('Where did the five nations live?', 'Around today\'s New York State', 'In Florida', 'In California')
        ],
        src: [W('Haudenosaunee'), W('Pueblo_Revolt'), W('Taos_Pueblo')]
      },
      {
        id: 'americas-maps', title: 'How they pictured the world', year: 1450, yearTo: 1585, lat: 19.062, lon: -98.308,
        text: [
          'On many Mexican maps the roads are marked with footprints. A map like this tells you a story as you walk it. The Mapa de Cuauhtinchan No. 2, painted on bark paper in the 1500s, follows a people out of a cave with seven chambers, past battles and mountains, to the land they claim. It is history, law and geography on one sheet.',
          'The Codex Mendoza, made around 1541 by Mexican artists for a Spanish official, opens with Tenochtitlan as a blue square of water cut into four by canals. In the middle sits the eagle on its cactus. The four parts of the city stand for the four directions of the world.',
          'The Incas laid their map out on the ground. Forty-one or forty-two imaginary lines ran out from the sun temple in Cusco, and along them stood holy places: springs, rocks, bends in the road. Families looked after each line. You learned the map by walking and praying.',
          'Around 1580 the king of Spain sent a questionnaire to every town in his American lands and asked for a map. Many came back drawn by local painters in a mix of styles: hill signs and footprints from before, churches and crosses from after. You can see two ways of picturing the world meeting on the same page.'
        ],
        pic: 'pics/americas-codex-mendoza.webp',
        quiz: [
          Q('How do many old Mexican maps show a road?', 'With footprints', 'With a red line', 'With arrows'),
          Q('What ran out from the sun temple in Cusco?', 'Lines of holy places', 'Aqueducts of gold', 'Railways'),
          Q('Who asked every town for a map around 1580?', 'The king of Spain', 'Montezuma', 'The pope')
        ],
        src: [W('Mapa_de_Cuauhtinchan_No._2'), W('Codex_Mendoza'), W('Ceque_system'), W('Relaciones_geogr%C3%A1ficas')]
      }
    ],
    places: [
      P('Caral', 'near Supe, Peru', -10.894, -77.52, -2600, -2000),
      P('Poverty Point', 'Louisiana, USA', 32.637, -91.411, -1700, -1100),
      P('San Lorenzo', 'Veracruz, Mexico', 17.733, -94.8, -1400, -900),
      P('La Venta', 'Tabasco, Mexico', 18.105, -94.032, -900, -400),
      P('Chavin de Huantar', 'Ancash, Peru', -9.593, -77.178, -1200, -400),
      P('Nazca lines', 'Nazca, Peru', -14.697, -75.135, -200, 600),
      P('Monte Alban', 'Oaxaca, Mexico', 17.044, -96.768, -500, 850),
      P('Teotihuacan', 'near Mexico City, Mexico', 19.692, -98.844, -100, 750),
      P('Cholula', 'Cholula, Mexico', 19.062, -98.308, -200, 1680),
      P('Yax Mutal (Tikal)', 'Peten, Guatemala', 17.222, -89.624, -400, 900),
      P('Calakmul', 'Campeche, Mexico', 18.105, -89.811, -300, 900),
      P('Lakamha (Palenque)', 'Chiapas, Mexico', 17.484, -92.046, -226, 799),
      P('Caracol', 'Belize', 16.764, -89.118, 331, 900),
      P('Copan', 'Copan Ruinas, Honduras', 14.838, -89.142, 426, 822),
      P('Uxmal', 'Yucatan, Mexico', 20.359, -89.771, 600, 1000),
      P('Chichen Itza', 'Yucatan, Mexico', 20.683, -88.569, 600, 1200),
      P('Mayapan', 'Yucatan, Mexico', 20.629, -89.461, 1200, 1450),
      P('Tulum', 'Quintana Roo, Mexico', 20.215, -87.429, 1200, 1550),
      P('El Tajin', 'Veracruz, Mexico', 20.448, -97.378, 600, 1200),
      P('Tollan (Tula)', 'Hidalgo, Mexico', 20.063, -99.341, 900, 1150, 'approx', 'Usually matched with the Tollan of Toltec stories; the stories also use the name for other great cities.'),
      P('Tiwanaku', 'near La Paz, Bolivia', -16.555, -68.673, 400, 1000),
      P('Sipan', 'near Chiclayo, Peru', -6.801, -79.602, 50, 700),
      P('Chan Chan', 'Trujillo, Peru', -8.111, -79.075, 900, 1470),
      P('Pachacamac', 'near Lima, Peru', -12.252, -76.906, 200, 1533),
      P('Cusco', 'Cusco, Peru', -13.517, -71.979, 1200, 1680),
      P('Machu Picchu', 'near Cusco, Peru', -13.163, -72.546, 1450, 1572),
      P('Ollantaytambo', 'near Cusco, Peru', -13.258, -72.263, 1440, 1537),
      P('Cajamarca', 'Cajamarca, Peru', -7.157, -78.517, 1460, 1680),
      P('Quito', 'Quito, Ecuador', -0.22, -78.513, 1487, 1680),
      P('Teyuna (Ciudad Perdida)', 'near Santa Marta, Colombia', 11.038, -73.925, 800, 1600),
      P('Bacata (Muisca)', 'Funza, near Bogota, Colombia', 4.716, -74.212, 1450, 1538),
      P('Kuhikugu', 'Upper Xingu, Brazil', -12.558, -53.111, 500, 1600, 'approx', 'Dates are rough. Local Kuikuro people are the likely descendants of its builders.'),
      P('Marajo', 'Marajo Island, Brazil', -0.979, -49.582, 400, 1300),
      P('Pueblo Bonito (Chaco)', 'New Mexico, USA', 36.061, -107.962, 850, 1140),
      P('Cliff Palace (Mesa Verde)', 'Colorado, USA', 37.167, -108.473, 1190, 1300),
      P('Acoma', 'Acoma Pueblo, New Mexico, USA', 34.897, -107.582, 1150, 1680),
      P('Taos', 'Taos Pueblo, New Mexico, USA', 36.439, -105.542, 1100, 1680),
      P('Paquime', 'Casas Grandes, Mexico', 30.376, -107.956, 1130, 1450),
      P('Cahokia', 'Collinsville, Illinois, USA', 38.654, -90.064, 1050, 1350),
      P('Moundville', 'Alabama, USA', 33.005, -87.631, 1000, 1450),
      P('Etowah', 'Cartersville, Georgia, USA', 34.128, -84.807, 1000, 1550),
      P('Serpent Mound', 'Ohio, USA', 39.026, -83.43, 1070, 1200, 'disputed', 'A date around 1070 AD is common. Other tests point to about 300 BC.'),
      P('Onondaga', 'near Syracuse, New York, USA', 42.94, -76.13, 1450, 1680, 'approx', 'Meeting place of the Haudenosaunee council; the village itself moved several times.'),
      P('Caguana', 'Utuado, Puerto Rico', 18.297, -66.782, 1200, 1500),
      P('Guanahani', 'San Salvador Island, Bahamas', 24.06, -74.48, 1492, 1513, 'disputed', 'Where Columbus first landed. San Salvador is the usual choice; other islands have been proposed.'),
      P('La Isabela', 'near Puerto Plata, Dominican Republic', 19.888, -71.08, 1494, 1500),
      P('Santo Domingo', 'Santo Domingo, Dominican Republic', 18.462, -69.936, 1496, 1680),
      P('Tlaxcala', 'Tlaxcala, Mexico', 19.315, -98.236, 1350, 1680),
      P('Cempoala', 'Veracruz, Mexico', 19.447, -96.404, 1200, 1577),
      P('Tenochtitlan', 'Mexico City, Mexico', 19.435, -99.131, 1325, 1521),
      P('Tlatelolco', 'Mexico City, Mexico', 19.451, -99.138, 1337, 1521)
    ]
  });
})();
