/* GEOGRAPHY guided journeys, 600 AD to 1917. Own words; sources in src. Sea legs have extra steps so that the line stays on the water. */
(function () {
  const W = t => 'https://en.wikipedia.org/wiki/' + t;
  const S = (name, lat, lon, year, text, status) => ({ name, lat, lon, year, text, status: status || 'certain' });

  GEO.put('journeys-later', { journeys: [
    {
      id: 'journey-xuanzang', name: 'Xuanzang walks to India for the books', era: 'silkroad', status: 'approx',
      note: 'The start is given as 627 or 629, and the years on the way are worked out from his own book and his biography.',
      steps: [
        S('Chang\'an', 34.27, 108.95, 629, 'A young monk is troubled: the Chinese copies of the Buddhist books do not agree. He decides to fetch the originals. Travel abroad is forbidden, so he slips out of the city.'),
        S('Dunhuang and the desert', 40.14, 94.66, 629, 'He passes the last watchtowers at night and drops his water bag in the Gobi. After days without a drink his horse finds a pool.', 'approx'),
        S('Turpan', 42.95, 89.19, 630, 'The king of the oasis likes him so much that he will not let him go. Xuanzang stops eating until he gives in, and leaves with gold, horses and letters to other kings.'),
        S('Samarkand', 39.65, 66.98, 630, 'Over the icy Tian Shan and down into the busiest market town on the Silk Road. He notes what people believe, wear and trade.', 'approx'),
        S('Bamiyan', 34.83, 67.83, 630, 'Two giant Buddhas stand in the cliff, shining with gold. The Taliban blew them up in 2001. His description helps us to picture them.', 'approx'),
        S('Kashmir', 34.09, 74.8, 631, 'Two years of study. He learns Sanskrit well enough to argue in it, which Indian monks do for sport.', 'approx'),
        S('Nalanda', 25.137, 85.444, 637, 'The great monastery school. Its head, said to be over a hundred years old, takes him on as a pupil. He stays for years, with trips all over India.', 'approx'),
        S('Kannauj', 27.05, 79.92, 643, 'King Harsha holds a grand debate in his honour. It is said that nobody dared to take him on.', 'approx'),
        S('Khotan', 37.11, 79.93, 644, 'On the way home over the Pamirs an elephant drowned and books were lost. He writes to the emperor: sorry that I left without asking.', 'approx'),
        S('Chang\'an again', 34.22, 108.96, 645, 'Crowds line the road. He brings 657 texts and spends the rest of his life putting them into Chinese. Centuries later he became a hero of the novel Journey to the West.')
      ],
      src: [W('Xuanzang'), W('Nalanda_mahavihara'), W('Great_Tang_Records_on_the_Western_Regions')]
    },
    {
      id: 'journey-leif', name: 'Leif Erikson sails to Vinland', era: 'medieval', status: 'traditional',
      note: 'The story comes from two Icelandic sagas written about 200 years later, and they differ. The Norse house site in Newfoundland is proven. That Leif himself lived there is likely but not proven.',
      steps: [
        S('Brattahlid', 61.15, -45.52, 1000, 'Leif grows up on his father Erik the Red\'s farm in Greenland. Another sailor, blown off course, has told of wooded coasts in the west. Greenland has hardly any wood.', 'traditional'),
        S('Up the Greenland coast', 64.2, -52.5, 1000, 'It makes sense to sail north first and cross where the sea is narrowest.', 'approx'),
        S('Helluland', 66.5, -61.6, 1000, '"Flat stone land": rock and ice, good for nothing. This is probably Baffin Island.', 'approx'),
        S('Markland', 54.0, -57.5, 1000, '"Forest land", with long white beaches. This fits the coast of Labrador.', 'approx'),
        S('L\'Anse aux Meadows', 51.595, -55.531, 1000, 'A camp with turf houses and a forge. Archaeologists found it in the 1960s. Wood there was cut with metal tools in exactly 1021.'),
        S('Vinland', 48.0, -64.0, 1000, '"Wine land", with wild grapes. Grapes do not grow in Newfoundland, so the Norse must have gone further south. Butternuts found in the camp say the same.', 'disputed'),
        S('Home again', 61.15, -45.52, 1001, 'He comes back with timber and grapes. On the way he rescues a shipwrecked crew, and from then on he is Leif the Lucky. Others tried to settle but clashed with the people who lived there, and gave up.', 'traditional')
      ],
      src: [W('Leif_Erikson'), W('L%27Anse_aux_Meadows'), W('Vinland')]
    },
    {
      id: 'journey-bar-sauma', name: 'Rabban Bar Sauma: Marco Polo the other way', era: 'silkroad', status: 'approx',
      note: 'We know his trip from a Syriac text based on his own diary. The years before 1287 are approximate.',
      steps: [
        S('Khanbaliq', 39.92, 116.39, 1275, 'A Christian monk, born near today\'s Beijing, sets out with his pupil Markos. They want to see Jerusalem.', 'approx'),
        S('Khotan', 37.11, 79.93, 1276, 'War along the Silk Road. They are stuck in the oasis for months.', 'approx'),
        S('Maragheh', 37.39, 46.24, 1279, 'In Mongol Persia they meet the head of their church. The road to Jerusalem is not safe.', 'approx'),
        S('Baghdad', 33.34, 44.4, 1281, 'Surprise: Markos is elected Patriarch of the whole Church of the East. He can speak with the Mongols, which helps.'),
        S('Constantinople', 41.01, 28.98, 1287, 'The Mongol khan sends Bar Sauma to Europe as his ambassador: shall we attack Egypt together? In Constantinople he admires Hagia Sophia.'),
        S('Past Sicily', 38.4, 15.2, 1287, 'He sees Mount Etna erupt on 18 June, and a few days later watches a sea battle near Naples. He is struck that the knights leave civilians alone.'),
        S('Rome', 41.9, 12.48, 1287, 'The Pope has just died. The cardinals are amazed that there are Christians in China.'),
        S('Paris', 48.86, 2.35, 1287, 'King Philip of France shows him the Sainte-Chapelle and its relics. He counts thousands of students.', 'approx'),
        S('Bordeaux', 44.84, -0.58, 1287, 'The king of England is here in his French lands. The monk from Beijing gives him communion.', 'approx'),
        S('Rome again', 41.9, 12.48, 1288, 'A new pope welcomes him and lets him say mass. The crowd cannot follow a word, but says that the service is the same.'),
        S('Baghdad', 33.34, 44.4, 1288, 'Home with letters and gifts. The alliance never came about. He wrote it all down.')
      ],
      src: [W('Rabban_Bar_Sauma'), W('Yahballaha_III')]
    },
    {
      id: 'journey-marco-polo', name: 'Marco Polo, 24 years away', era: 'silkroad', status: 'approx',
      note: 'He told his story in prison to a writer of romances, and some parts are second-hand. A few scholars doubted that he reached China. Most now accept that he did, because he knew details of money and salt that no one could have made up.',
      steps: [
        S('Venice', 45.438, 12.336, 1271, 'Marco is 17. His father and uncle have been to Kublai Khan\'s court before, and now take him with them.'),
        S('Acre', 32.93, 35.08, 1271, 'The last big crusader port. The khan had asked for a hundred learned men. They got two friars, who soon turned back.'),
        S('Hormuz', 27.1, 56.45, 1272, 'They mean to go by sea, but the boats are sewn together with coconut string. They decide to walk.', 'approx'),
        S('Over the Pamirs', 38.4, 73.5, 1273, 'So high, he says, that birds do not fly there, and fire burns without much heat. He is right about the fire. The big curly-horned sheep is now called the Marco Polo sheep.', 'approx'),
        S('Dunhuang', 40.14, 94.66, 1274, 'Out of the Taklamakan desert, where, he says, spirits call travellers by name.', 'approx'),
        S('Shangdu', 42.36, 116.18, 1275, 'Kublai Khan\'s summer capital, the "Xanadu" of the poem. Marco is about 21 and the khan likes his stories.'),
        S('Khanbaliq', 39.92, 116.39, 1276, 'The winter capital, today\'s Beijing. He sees paper money, and black stones that burn: coal.', 'approx'),
        S('Yunnan', 25.04, 102.71, 1280, 'He says that the khan sent him on errands far to the south-west.', 'approx'),
        S('Hangzhou', 30.25, 120.17, 1285, 'The finest city in the world, he calls it, with canals like home but many times the size.', 'approx'),
        S('Quanzhou', 24.87, 118.68, 1292, 'One of the two biggest harbours on Earth. The Polos escort a princess by sea to her wedding in Persia.', 'approx'),
        S('Sumatra', 4.5, 97.5, 1292, 'Five months waiting for the wind. He sees a "unicorn", ugly and fond of mud: a rhinoceros.', 'approx'),
        S('Sri Lanka', 6.93, 79.85, 1293, 'The best island of its size in the world, with the biggest ruby.', 'approx'),
        S('Hormuz', 27.1, 56.45, 1294, 'Most of the people on the ships have died on the way. The princess marries the old groom\'s son.', 'approx'),
        S('Constantinople', 41.01, 28.98, 1295, 'Over the mountains to the Black Sea and on. In Trebizond they are robbed of part of their fortune.', 'approx'),
        S('Venice', 45.438, 12.336, 1295, 'Back after 24 years. Three years later he was a prisoner in Genoa with nothing to do but talk. Columbus owned a copy of his book.')
      ],
      src: [W('Marco_Polo'), W('The_Travels_of_Marco_Polo')]
    },
    {
      id: 'journey-ibn-battuta', name: 'Ibn Battuta, the man who never went back the same way', era: 'medieval', status: 'approx',
      note: 'He dictated his book from memory in 1354-1355. Some dates do not fit together, and parts, such as his visit to Beijing, are doubted.',
      steps: [
        S('Tangier', 35.777, -5.804, 1325, 'He is 21 and leaves for Mecca alone, on a donkey, crying. He will be gone for 24 years.'),
        S('Cairo', 30.04, 31.24, 1326, 'The mother of cities, he calls it, with people moving like waves of the sea.'),
        S('Damascus', 33.51, 36.31, 1326, 'He sees charities for everything. One of them pays for dishes that servants have broken.'),
        S('Mecca', 21.42, 39.83, 1326, 'The pilgrimage is done and he could go home. He does not feel like it.'),
        S('Baghdad', 33.34, 44.4, 1327, 'Still half in ruins from the Mongols, though he praises its bath-houses, where you get three towels.'),
        S('Mogadishu', 2.04, 45.34, 1331, 'A very large town, where guests are fed rice with everything. The people, he says, are very fat.', 'approx'),
        S('Kilwa', -8.958, 39.52, 1331, 'On the coast of today\'s Tanzania, one of the most beautiful towns in the world.', 'approx'),
        S('Constantinople', 41.01, 28.98, 1332, 'He travels along with a Byzantine princess who is going home to have her baby, and chats with the emperor.', 'approx'),
        S('The Volga, frozen', 46.35, 48.04, 1333, 'It is so cold that he wears three fur coats and cannot get on his horse without help.', 'approx'),
        S('Delhi', 28.52, 77.18, 1334, 'The sultan makes him a judge. The pay is splendid and the sultan is likely to kill you. He lasts for about seven years.', 'approx'),
        S('The Maldives', 4.17, 73.51, 1343, 'He is a judge again and marries several times. He fails to make the women wear more clothes.', 'approx'),
        S('Quanzhou', 24.87, 118.68, 1345, 'China is the safest country for a traveller, he says. But it is all so foreign to him that he prefers to stay indoors.', 'disputed'),
        S('Damascus', 33.51, 36.31, 1348, 'On the way home he runs into the Black Death. Two thousand people are dying in a day, he writes.'),
        S('Fez', 34.06, -4.98, 1349, 'Home. Both his parents are dead, his mother only just. He does not stay long.'),
        S('Timbuktu', 16.77, -3.01, 1353, 'One last trip, over the Sahara to Mali. He praises how safe and fair it is, and complains about the king\'s presents.'),
        S('Fez', 34.06, -4.98, 1354, 'The sultan orders him to tell it all to a scribe. By one modern count he had covered some 73,000 miles.')
      ],
      src: [W('Ibn_Battuta'), W('The_Rihla')]
    },
    {
      id: 'journey-zheng-he', name: 'Zheng He\'s treasure fleets', era: 'exploration', status: 'approx',
      note: 'This puts stops from several of the seven voyages (1405-1433) into one line. Zheng He himself did not necessarily go to the farthest ports.',
      steps: [
        S('Nanjing', 32.061, 118.779, 1405, 'The fleet is built here, in dry docks you can still visit. About 27,000 people go on board: sailors, soldiers, doctors, cooks, interpreters.'),
        S('Changle', 25.96, 119.52, 1405, 'On the coast of Fujian they wait for the winter wind that blows to the south. Zheng He later sets up a stone here that lists his voyages.'),
        S('Champa', 13.78, 109.22, 1406, 'First stop, in the south of today\'s Vietnam.', 'approx'),
        S('Java', -7.2, 112.73, 1406, 'They walk into a civil war and lose 170 men by mistake. The king has to pay for it in gold.', 'approx'),
        S('Malacca', 2.189, 102.251, 1406, 'A small new port gets the emperor\'s protection and turns into the hub of the region. It becomes the fleet\'s storehouse.', 'approx'),
        S('Palembang', -2.99, 104.76, 1407, 'They defeat a pirate chief and take him to Nanjing to be executed.'),
        S('Galle', 6.03, 80.22, 1411, 'On Sri Lanka they fight a king and carry him off. They also leave a stone in Chinese, Tamil and Persian that honours three religions.', 'approx'),
        S('Calicut', 11.248, 75.78, 1411, 'The great spice market of India, "the most important country in the Western Ocean". Ninety years later Vasco da Gama lands in the same place.', 'approx'),
        S('Hormuz', 27.1, 56.45, 1414, 'The fourth voyage goes as far as the Persian Gulf for pearls, carpets and lions.', 'approx'),
        S('Aden', 12.79, 45.02, 1417, 'The sultan of Aden sends a giraffe, zebras and ostriches.', 'approx'),
        S('Malindi', -3.22, 40.12, 1418, 'On the coast of Kenya. A giraffe from here had already walked into the palace, and scholars said it was a heavenly unicorn.', 'approx'),
        S('Nanjing', 32.061, 118.779, 1433, 'The seventh voyage comes home, probably without Zheng He, who may have died at sea. The ships were left to rot.')
      ],
      src: [W('Zheng_He'), W('Ming_treasure_voyages'), W('Galle_Trilingual_Inscription')]
    },
    {
      id: 'journey-columbus', name: 'Columbus, the first voyage', era: 'exploration', status: 'certain',
      note: 'His logbook survives only in a copy. Where exactly he landed first is argued about. Most say San Salvador.',
      steps: [
        S('Palos', 37.23, -6.89, 1492, 'On 3 August three small ships leave with about 90 men, many of them from this one harbour.'),
        S('Gomera', 28.09, -17.11, 1492, 'In the Canary Islands they mend a rudder and load water. Columbus knows that the wind here blows to the west.'),
        S('The open Atlantic', 27.0, -45.0, 1492, 'He keeps two sets of figures, one of them shorter, so as not to scare the crew. Or so his log says. Weeds float on the sea, and the men begin to grumble.', 'approx'),
        S('Guanahani', 24.035, -74.498, 1492, '12 October, two in the morning: land! The Lucayan people swim out with parrots and cotton. He writes that they would make good servants.', 'disputed'),
        S('Cuba', 21.08, -75.63, 1492, 'He thinks it is the mainland of Asia and sends a man who speaks Arabic to look for the Great Khan.'),
        S('Hispaniola', 19.75, -72.2, 1492, 'On Christmas Eve a ship\'s boy has the helm and the Santa Maria runs aground. From her wood they build a fort, and 39 men stay behind. All of them will be dead within the year.'),
        S('The Azores', 36.97, -25.1, 1493, 'He goes home by a northern route, where the wind blows to the east. It is his best idea. A storm almost sinks him.'),
        S('Palos', 37.23, -6.89, 1493, '15 March. He brings gold, parrots and several kidnapped Taino. Six months later he sails again, with 17 ships and over a thousand settlers.')
      ],
      src: [W('Voyages_of_Christopher_Columbus'), W('Christopher_Columbus')]
    },
    {
      id: 'journey-magellan', name: 'Magellan and Elcano: the first time around', era: 'exploration', status: 'certain',
      note: 'We owe most of the story to Antonio Pigafetta, an Italian on board who kept a diary and lived.',
      steps: [
        S('Sanlucar', 36.78, -6.35, 1519, '20 September: five ships, about 270 men from a dozen countries, and 20,000 little bells for trading.'),
        S('Rio de Janeiro', -22.9, -43.2, 1519, 'Two weeks of fresh fruit. Then south, looking into every bay for a way through.'),
        S('San Julian', -49.3, -67.7, 1520, 'Winter on the bare coast of Patagonia. Three captains mutiny. Magellan has one killed, one beheaded and one left behind on the shore.'),
        S('The Strait', -53.5, -70.8, 1520, 'He finds the way through, 350 miles of cliffs and wind. One ship turns round and sneaks home. Fires burn on the southern shore, so he calls it Tierra del Fuego, land of fire.'),
        S('The empty Pacific', -15.0, -140.0, 1521, 'Over three months with hardly an island. They eat sawdust, leather and rats, and man after man dies of scurvy.', 'approx'),
        S('Guam', 13.44, 144.79, 1521, 'Islanders come on board and take what is loose. Magellan burns their village and calls the place the Isles of Thieves.'),
        S('Cebu', 10.29, 123.9, 1521, 'His slave Enrique, from the Malay world, can talk to the people here. He may be the first person who had ever gone right round the globe.'),
        S('Mactan', 10.3, 123.97, 1521, '27 April. Magellan wants to show off his armour. Lapulapu\'s warriors aim at his legs.'),
        S('Tidore', 0.68, 127.4, 1521, 'The spice islands at last. They load cloves. Only two ships are left, and one of them leaks.'),
        S('Across the Indian Ocean', -38.0, 70.0, 1522, 'Elcano takes the Victoria far to the south to keep away from the Portuguese. No stops, no food.', 'approx'),
        S('Round the Cape', -35.5, 19.0, 1522, 'It takes weeks of storm to get past the end of Africa.'),
        S('Cape Verde', 15.0, -23.6, 1522, 'They pretend to come from America. The Portuguese see the cloves and arrest about a dozen men. And why is it Thursday here, when the diary says Wednesday?'),
        S('Sanlucar', 36.78, -6.35, 1522, '6 September: 18 men, thin as ghosts. The cloves in the hold pay for the whole expedition.')
      ],
      src: [W('Magellan_expedition'), W('Antonio_Pigafetta'), W('Juan_Sebasti%C3%A1n_Elcano'), W('Enrique_of_Malacca')]
    },
    {
      id: 'journey-cook', name: 'Cook\'s first voyage, with Tupaia', era: 'exploration', status: 'certain',
      steps: [
        S('Plymouth', 50.37, -4.14, 1768, 'The Endeavour is a fat old coal ship, 94 people and a goat that has been round the world before. Officially they are off to watch Venus cross the Sun.'),
        S('Rio de Janeiro', -22.9, -43.2, 1768, 'The viceroy thinks they are smugglers. The botanist Joseph Banks climbs out of a window at night to collect plants.'),
        S('Cape Horn', -55.98, -67.27, 1769, 'On Tierra del Fuego a party is caught in the snow and two servants freeze to death.'),
        S('Tahiti', -17.5, -149.5, 1769, 'Three months. They watch Venus on 3 June. Tupaia, priest and navigator, comes aboard, and his pupil Taiata with him. Cook opens his secret orders: find the southern continent.'),
        S('Raiatea', -16.82, -151.44, 1769, 'Tupaia\'s home. He draws a chart of the islands he knows, from memory.'),
        S('Gisborne', -38.67, 178.02, 1769, 'New Zealand. The first meeting goes badly, and several Maori are shot. Then it turns out that they understand Tupaia, 2,500 miles from his home.'),
        S('Around New Zealand', -41.1, 174.3, 1770, 'In six months Cook charts 2,400 miles of coast. He proves that there are two islands and no continent.'),
        S('Botany Bay', -34.0, 151.2, 1770, 'Australia. Nobody here understands Tupaia. Two men stand against the landing, and they are fired on.'),
        S('Great Barrier Reef', -15.47, 145.25, 1770, 'They hit the reef at night and throw the guns overboard to float free. It takes seven weeks to mend the ship. The local people call a hopping animal gangurru.'),
        S('Batavia', -6.13, 106.81, 1770, 'Nobody has died of scurvy so far. Then, in this feverish port, Tupaia, Taiata and many others fall ill and die.'),
        S('Cape Town', -33.92, 18.42, 1771, 'Many of those who left England are dead, most of them from illness caught in Batavia. The goat is fine.'),
        S('The Downs', 51.2, 1.42, 1771, 'Home in July. Banks becomes famous, Cook gets a promotion, and the goat a silver collar.')
      ],
      src: [W('First_voyage_of_James_Cook'), W('Tupaia_(navigator)'), W('HMS_Endeavour')]
    },
    {
      id: 'journey-lewis-clark', name: 'Lewis and Clark cross a continent', era: 'exploration', status: 'certain',
      note: 'The land was not empty. They crossed the homelands of dozens of nations, and would not have survived without their help.',
      steps: [
        S('Camp Dubois', 38.8, -90.1, 1804, '14 May. President Jefferson has just bought a huge piece of land from France and wants to know what is in it. About 45 people row up the Missouri.'),
        S('Sioux City', 42.46, -96.38, 1804, 'Sergeant Floyd dies, probably of a burst appendix. He is the only one they lose in over two years.'),
        S('Fort Mandan', 47.3, -101.09, 1804, 'Winter among the Mandan in North Dakota, at 45 below zero. Here Sacagawea, a Shoshone aged about 16, joins with her French-Canadian husband. She has a baby in February.'),
        S('Great Falls', 47.53, -111.2, 1805, 'Five waterfalls in a row. It takes a month to drag the boats round them over cactus.'),
        S('Lemhi Pass', 44.97, -113.44, 1805, 'Lewis climbs the ridge and expects to see a river down to the sea. He sees more mountains. They need horses. The Shoshone chief turns out to be Sacagawea\'s brother.'),
        S('Weippe Prairie', 46.35, -115.93, 1805, 'They stagger out of the snowy Bitterroots, starving. The Nez Perce talk about killing them. An old woman says: let them be.'),
        S('Fort Clatsop', 46.13, -123.88, 1805, 'Ocean in view! They vote on where to spend the winter, and Sacagawea and York, whom Clark held in slavery, have a say. It rains on all but twelve days.'),
        S('St. Louis', 38.63, -90.2, 1806, '23 September. People had given them up for dead. Lewis brings home notes on hundreds of plants and animals that were new to science. York asks for his freedom, and Clark says no.')
      ],
      src: [W('Lewis_and_Clark_Expedition'), W('Sacagawea'), W('York_(explorer)')]
    },
    {
      id: 'journey-darwin', name: 'Darwin on the Beagle', era: 'exploration', status: 'certain',
      steps: [
        S('Plymouth', 50.37, -4.14, 1831, '27 December. He is 22, meant to become a vicar, and seasick almost from the first hour. It never gets better.'),
        S('Cape Verde', 14.92, -23.51, 1832, 'A white band of sea shells runs through the cliff, high above the water. The land must have risen. He decides to write a book.'),
        S('Salvador', -12.98, -38.49, 1832, 'His first rainforest. He writes that delight is a weak word for it. He also sees slavery, and hates it.'),
        S('Punta Alta', -38.88, -62.07, 1832, 'Near Bahia Blanca he digs out bones of giant animals. They look like big versions of the sloths and armadillos that live there now. Why?'),
        S('Tierra del Fuego', -54.93, -67.6, 1833, 'Three Fuegians who had been taken to England are brought home. The mission fails in days.'),
        S('Falkland Islands', -51.55, -58.0, 1833, 'The fox here is found nowhere else and is so tame that he fears for it. It died out in 1876.'),
        S('Valdivia and Concepcion', -36.83, -73.05, 1835, 'A great earthquake. Afterwards he finds mussel beds lifted out of the sea by several feet. So that is how mountains grow.'),
        S('Galapagos', -0.83, -91.13, 1835, 'Five weeks. The vice-governor says that he can tell from the shell which island a tortoise is from. Darwin eats the tortoises and only later sees the point.'),
        S('Tahiti', -17.5, -149.5, 1835, 'He looks down on a ring of reef from a hill and works out how coral atolls are made. He is right.'),
        S('Sydney', -33.86, 151.21, 1836, 'He watches a platypus and wonders whether two creators have been at work.'),
        S('Cocos Islands', -12.17, 96.83, 1836, 'An atoll at last, to test his idea.'),
        S('Cape Town', -33.92, 18.42, 1836, 'He dines with the astronomer John Herschel, who calls the origin of species "that mystery of mysteries".'),
        S('Falmouth', 50.15, -5.07, 1836, '2 October, in the rain. He never leaves Britain again. The book that shakes the world comes out 23 years later.')
      ],
      src: [W('Second_voyage_of_HMS_Beagle'), W('Charles_Darwin'), W('Falkland_Islands_wolf')]
    },
    {
      id: 'journey-shackleton', name: 'Shackleton brings everyone home', era: 'exploration', status: 'certain',
      note: 'This is the story of the Endurance party. On the other side of Antarctica a second group laid food depots for a crossing that never came, and three of its men died.',
      steps: [
        S('Plymouth', 50.37, -4.14, 1914, 'In August the Endurance sails to cross Antarctica on foot. War has just broken out.'),
        S('Grytviken', -54.28, -36.51, 1914, 'The whalers on South Georgia say that the ice is the worst they have ever seen. On 5 December they go anyway.'),
        S('Stuck in the Weddell Sea', -76.5, -31.0, 1915, 'In January the ice closes round the ship, a day\'s sail from land. They wait and drift, with football and sing-songs, for nine months.', 'approx'),
        S('The Endurance sinks', -68.74, -52.33, 1915, 'The ice crushes her. The 28 men camp on the floe with three boats. The wreck was found in 2022, nearly two miles down and standing upright.'),
        S('Elephant Island', -61.1, -54.85, 1916, 'After five months on the drifting ice they take to the boats. It is their first solid ground for 497 days. No one will ever look for them here.'),
        S('The James Caird', -58.0, -46.0, 1916, 'On 24 April six men set off in a 22-foot boat over the worst sea in the world. Frank Worsley sees the Sun four times in 16 days to steer by.', 'approx'),
        S('King Haakon Bay', -54.15, -37.25, 1916, 'They land on the wrong side of South Georgia. Between them and help are mountains that nobody has ever crossed.'),
        S('Stromness', -54.16, -36.71, 1916, 'Thirty-six hours over glaciers with a rope and screws in their boots. On 20 May they knock on the manager\'s door. He turns away and weeps.'),
        S('Punta Arenas', -53.16, -70.91, 1916, 'Three rescue ships fail in the ice. Chile lends him a small tug, the Yelcho.'),
        S('Elephant Island again', -61.1, -54.85, 1916, '30 August. "Are you all well?" "All well!" All 22 men who had waited under two upturned boats are alive.')
      ],
      src: [W('Imperial_Trans-Antarctic_Expedition'), W('Ernest_Shackleton'), W('Voyage_of_the_James_Caird'), W('Endurance_(1912_ship)')]
    }
  ] });
})();
