/* GEOGRAPHY textbook era: medieval Europe and its neighbours. Own words; sources in src. */
(function () {
  const W = t => 'https://en.wikipedia.org/wiki/' + t;
  const P = (name, modern, lat, lon, from, to, status, note) => ({ name, modern, lat, lon, from, to, status: status || 'certain', ...(note ? { note } : {}) });
  const Q = (q, a, ...wrong) => ({ q, a, wrong });

  GEO.put('eras/medieval', {
    id: 'medieval', name: 'Vikings, Byzantium and medieval Europe', from: 527, to: 1492,
    view: { lat: 48, lon: 15, zoom: 3.4 },
    intro: 'A thousand years often skipped as "the dark ages". Look closer: golden Constantinople, Viking ships in Baghdad\'s trade, lamp-lit Cordoba, wars sold as holy, cathedrals taller than the pyramids, and a plague that emptied villages and raised wages.',
    pages: [
      {
        id: 'medieval-byzantium', title: 'Rome did not fall here', year: 527, yearTo: 1453, lat: 41.012, lon: 28.976,
        text: [
          'The western half of the Roman Empire broke up in the 400s. The eastern half carried on for another thousand years from Constantinople, today\'s Istanbul. Its people spoke Greek, went to church, and called themselves Romans. "Byzantine" is a label invented after they were gone.',
          'Emperor Justinian (527-565) tried to win the west back and did retake Italy and North Africa for a while. He had Roman law put in order, and built Hagia Sophia in just five years. When it opened in 537 nothing on Earth had a bigger room inside. It has been a church, a mosque, a museum and, since 2020, a mosque again.',
          'In 541 plague struck his empire, the first great outbreak we can trace. Estimates of deaths over the next two centuries run from 15 to 100 million. That huge gap tells you how little is certain.',
          'The city was nearly impossible to take: sea on three sides, giant walls on the fourth, and a secret weapon from about 672. "Greek fire" was a liquid that burned even on water. The recipe is lost.'
        ],
        pic: 'pics/medieval-hagia-sophia.webp',
        chart: {
          type: 'timeline', title: 'Constantinople: one city, many turns', unit: 'year',
          x: ['Hagia Sophia opens', 'Plague arrives', 'Greek fire', 'Guard of northmen', 'Sacked by crusaders', 'Greeks take it back', 'Ottomans take it'],
          y: [537, 541, 672, 988, 1204, 1261, 1453],
          src: W('Byzantine_Empire')
        },
        quiz: [
          Q('What did the Byzantines call themselves?', 'Romans', 'Byzantines', 'Turks'),
          Q('How long did it take to build Hagia Sophia?', 'About five years', 'About a hundred years', 'One summer'),
          Q('What made Greek fire so frightening?', 'It burned on water', 'It was invisible', 'It was blue')
        ],
        src: [W('Byzantine_Empire'), W('Justinian_I'), W('Hagia_Sophia'), W('Greek_fire'), W('Plague_of_Justinian')]
      },
      {
        id: 'medieval-charlemagne', title: 'One king, three grandsons, two countries', year: 800, yearTo: 1000, lat: 50.776, lon: 6.084,
        text: [
          'Charlemagne was king of the Franks, a Germanic people who had settled in Gaul. By fighting almost every year he joined up most of western Europe. On Christmas Day 800 the pope crowned him emperor in Rome. The west had been without an emperor since 476.',
          'His favourite home was Aachen, now on the western edge of Germany, where his palace chapel still stands. He could barely write, though he kept practising. He still paid scholars to fix the schools and copy old books. Many Latin classics survive only because his monks copied them.',
          'In 843 his grandsons split the empire at Verdun. The western piece grew into France. The eastern piece grew into Germany. The long middle strip, from the Netherlands to Italy, was fought over by the other two for the next thousand years. Keep that strip in mind when you reach 1914.',
          'The eastern part became the Holy Roman Empire in 962. It was less a country than a huge club of hundreds of states under one elected ruler, and it lasted until 1806.'
        ],
        pic: 'pics/medieval-charlemagne.webp',
        quiz: [
          Q('What did the Treaty of Verdun do in 843?', 'Split Charlemagne\'s empire in three', 'Ended the Crusades', 'Founded England'),
          Q('The western part became...', 'France', 'Poland', 'Spain'),
          Q('Charlemagne\'s favourite seat was at...', 'Aachen', 'London', 'Kyiv')
        ],
        src: [W('Charlemagne'), W('Treaty_of_Verdun'), W('Holy_Roman_Empire')]
      },
      {
        id: 'medieval-vikings', title: 'Vikings: raiders with a price list', year: 793, yearTo: 1066, lat: 59.337, lon: 17.545,
        text: [
          'In June 793 ships from the north attacked the rich, undefended monastery of Lindisfarne off north-east England. That raid is the usual start of the Viking Age. "Viking" was something you did, a job at sea. Most Scandinavians were farmers.',
          'Their ships made it work. A longship could cross open sea, then slide up a river a few feet deep. Paris, Seville and Constantinople all saw them.',
          'Raiding turned into business. English kings paid them to go away, and, as the chart shows, the price kept rising. Others simply stayed. Danes settled so much of northern and eastern England that the area was called the Danelaw. Place names ending in -by, such as Derby and Whitby, still mark it. In France they got Normandy, the "land of the Northmen".',
          'They also founded or grew towns, Dublin and York among them. And no, there is no good evidence for horned helmets. That look comes from 19th-century opera costumes.'
        ],
        pic: 'pics/medieval-oseberg.webp',
        chart: {
          type: 'bar', title: 'Danegeld: silver England paid the Vikings', unit: 'pounds of silver',
          x: ['991', '994', '1007', '1012', '1018'], y: [10000, 16000, 36000, 48000, 82500],
          src: W('Danegeld')
        },
        quiz: [
          Q('Which raid usually marks the start of the Viking Age?', 'Lindisfarne, 793', 'Hastings, 1066', 'Rome, 410'),
          Q('What does the ending -by in English town names hint at?', 'Danish settlers', 'Roman forts', 'A castle'),
          Q('What is wrong with the horned helmet?', 'Vikings did not wear them', 'They were made of gold', 'Only women wore them')
        ],
        src: [W('Viking_Age'), W('Vikings'), W('Danelaw'), W('Danegeld')]
      },
      {
        id: 'medieval-rus', title: 'The river road to the gold city', year: 862, yearTo: 1240, lat: 50.45, lon: 30.524,
        text: [
          'Other Vikings, mostly from Sweden, went east. They rowed up the rivers from the Baltic, dragged their boats over the watersheds on logs, and floated down the Dnieper to Constantinople or down the Volga towards the Caspian. Furs, honey, wax and slaves went south. Silver came back, tens of thousands of Arab coins, still being dug up in Swedish fields.',
          'In 922 a diplomat from Baghdad, Ahmad ibn Fadlan, met them on the Volga. He admired their tall bodies, hated their washing habits, and described a chief\'s funeral in which a ship was burned. It is one of the best eyewitness accounts we have.',
          'Locals called these people Rus. Around Novgorod and Kyiv they mixed with the Slavs they traded with and ruled, and within a few generations they were Slavs themselves. In 988 Prince Volodymyr, or Vladimir, took Christianity from Constantinople.',
          'Kyivan Rus is claimed as a starting point by Ukraine, Russia and Belarus alike. All three grew from it in different ways. The Mongols destroyed Kyiv in 1240, and the northern and southern lands went their own ways after that.'
        ],
        pic: 'pics/medieval-rus-portage.webp',
        overlay: {
          type: 'lines', label: 'River roads of the Rus (simplified)', parts: [
            { name: 'Baltic to the Black Sea', line: [[17.55, 59.34], [24, 59.6], [30.3, 59.95], [31.28, 58.52], [31.5, 56.3], [32.05, 54.78], [30.52, 50.45], [35.1, 47.8], [32.6, 46.6], [30.2, 45.2], [28.98, 41.01]], from: 860, to: 1200, status: 'approx' },
            { name: 'Baltic to the Caspian by the Volga', line: [[30.3, 59.95], [33.5, 59.6], [38.5, 58.0], [44, 56.3], [49.1, 55.2], [48.4, 54.3], [46, 51.5], [47.5, 47.5], [48.5, 45.8]], from: 800, to: 1100, status: 'approx' }
          ]
        },
        quiz: [
          Q('How did the Rus get from the Baltic to the Black Sea?', 'Along rivers, dragging boats between them', 'Through the Suez Canal', 'On camels'),
          Q('Who wrote about a Viking ship burial on the Volga?', 'Ahmad ibn Fadlan', 'Marco Polo', 'Charlemagne'),
          Q('Where did Kyivan Rus take its Christianity from?', 'Constantinople', 'Dublin', 'Mecca')
        ],
        src: [W('Kievan_Rus%27'), W('Ahmad_ibn_Fadlan'), W('Volga_trade_route'), W('Trade_route_from_the_Varangians_to_the_Greeks')]
      },
      {
        id: 'medieval-vinland', title: 'Iceland, Greenland, and one step further', year: 874, yearTo: 1450, lat: 61.156, lon: -45.516,
        text: [
          'Look at the North Atlantic as stepping stones. Norway, Shetland, the Faroes, Iceland, Greenland, Canada: never more than a few days of open water. Norse farmers took them one at a time. Iceland was settled from the 870s, and in 930 its people set up the Althing, an open-air parliament.',
          'Erik the Red was thrown out of Iceland for killing, explored a huge icy island and named it Greenland. The sagas say he picked a nice name to attract settlers. It worked. The farms there held perhaps 2,000 to 3,000 people at their peak.',
          'His son Leif sailed on and reached a place he called Vinland. For centuries that was only a saga. Then in 1960 a Norwegian couple found Norse house foundations at L\'Anse aux Meadows, at the very top of Newfoundland. Cut wood from the site has been dated to the year 1021, nearly five centuries before Columbus.',
          'They did not stay. The local people were many and not impressed, and home was far. The Greenland farms themselves faded out in the 1400s. Colder weather, falling ivory prices and isolation are all blamed.'
        ],
        pic: 'pics/medieval-lanse-aux-meadows.webp',
        overlay: {
          type: 'lines', label: 'Norse stepping stones west (simplified)', parts: [
            { name: 'Norway to Iceland', line: [[5.32, 60.39], [-1.2, 60.3], [-6.8, 62], [-14, 64.2], [-21.94, 64.15]], from: 870, to: 1450, status: 'approx' },
            { name: 'Iceland to Greenland', line: [[-21.94, 64.15], [-36, 64.5], [-42, 60.5], [-45.52, 61.16]], from: 985, to: 1410, status: 'approx' },
            { name: 'Greenland to Newfoundland', line: [[-45.52, 61.16], [-53, 65.5], [-63, 66], [-61, 58], [-56, 53], [-55.53, 51.6]], from: 1000, to: 1030, status: 'approx' }
          ]
        },
        quiz: [
          Q('Where is the only proven Norse site in North America beyond Greenland?', 'Newfoundland', 'New York', 'Florida'),
          Q('What year has wood from that site been dated to?', '1021', '1492', '793'),
          Q('What was the Althing?', 'Iceland\'s open-air parliament', 'A type of ship', 'A god')
        ],
        src: [W('L%27Anse_aux_Meadows'), W('Norse_colonization_of_North_America'), W('Norse_settlements_in_Greenland'), W('Althing')]
      },
      {
        id: 'medieval-andalus', title: 'Al-Andalus: three faiths, one peninsula', year: 711, yearTo: 1492, lat: 37.89, lon: -4.78,
        text: [
          'In 711 an army of Berbers and Arabs crossed from Morocco and took most of Spain and Portugal in a few years. The rock where they landed was named after their commander: Jabal Tariq, the mountain of Tariq. Say it fast and you get Gibraltar.',
          'At its height around 1000 Cordoba was one of Europe\'s largest cities. Cautious historians say a little over 100,000 people, a famous older estimate says 450,000. It had paved and lit streets and great libraries. New crops such as oranges, rice and sugar came in with the rulers, along with the water channels to grow them.',
          'Was it a paradise of tolerance? Christians and Jews could live, work and write there, often better than minorities did further north. They also paid extra tax, had fewer rights, and suffered some violent periods. Both halves are true.',
          'Christian kingdoms in the north slowly pushed south over nearly eight centuries, with as many alliances as battles. Toledo fell in 1085, Granada in January 1492. Three months later Spain\'s rulers ordered every Jew to convert or leave. Estimates of those expelled run from 40,000 to 200,000.'
        ],
        pic: 'pics/medieval-cordoba.webp',
        chart: {
          type: 'timeline', title: 'Muslim rule in Spain, start to end', unit: 'year',
          x: ['Landing at Gibraltar', 'Caliph in Cordoba', 'Caliphate breaks up', 'Toledo falls', 'Cordoba falls', 'Seville falls', 'Granada falls'],
          y: [711, 929, 1031, 1085, 1236, 1248, 1492],
          src: W('Al-Andalus')
        },
        quiz: [
          Q('Where does the name Gibraltar come from?', 'The mountain of Tariq', 'A Roman general', 'The word for monkey'),
          Q('Which was the last Muslim-ruled city in Spain?', 'Granada', 'Toledo', 'Barcelona'),
          Q('What happened to Spain\'s Jews in 1492?', 'They had to convert or leave', 'They were given land', 'They sailed to China')
        ],
        src: [W('Al-Andalus'), W('Caliphate_of_C%C3%B3rdoba'), W('Reconquista'), W('Expulsion_of_Jews_from_Spain')]
      },
      {
        id: 'medieval-first-crusade', title: 'The First Crusade, seen from each side', year: 1095, yearTo: 1099, lat: 31.783, lon: 35.217,
        text: [
          'Seen from western Europe: in 1095 Pope Urban II called on knights to help the Christians of the east and take Jerusalem. He promised that the journey would count as penance for sins. Tens of thousands sewed on a cross and went. Many really believed it. Some also hoped for land.',
          'Seen by the Jews of the Rhineland: before the main army left, mobs attacked the Jewish communities of Worms, Mainz and Cologne. About 2,000 people were killed. Jewish prayers still remember them.',
          'Seen from Constantinople: the emperor had asked for some hired soldiers. Instead a vast, hungry army arrived that he did not control and never quite trusted.',
          'Seen from Jerusalem: its Muslim and Jewish people were besieged for five weeks. The city fell on 15 July 1099 and the crusaders killed a great many of them. Arab writers later said 70,000. Modern estimates are between 3,000 and 10,000, in a city of perhaps 30,000. Many Muslim rulers nearby were busy fighting each other, and at first saw the Franks as one more player.'
        ],
        pic: 'pics/medieval-jerusalem-1099.webp',
        overlay: {
          type: 'lines', label: 'Route of the First Crusade (simplified)', parts: [
            { name: 'France and Germany to Constantinople', line: [[4.84, 45.76], [8.4, 49.0], [12.1, 49.0], [16.4, 48.2], [19.05, 47.5], [20.46, 44.8], [23.32, 42.7], [26.56, 41.68], [28.98, 41.01]], from: 1096, to: 1097, status: 'approx' },
            { name: 'Southern French by the Balkans', line: [[1.44, 43.6], [7.7, 45.07], [13.8, 45.65], [19.5, 42.07], [22.94, 40.64], [28.98, 41.01]], from: 1096, to: 1097, status: 'approx' },
            { name: 'Constantinople to Jerusalem', line: [[28.98, 41.01], [29.72, 40.43], [30.5, 39.77], [32.48, 37.87], [35.48, 38.72], [36.18, 36.2], [35.83, 34.44], [35.08, 32.93], [35.22, 31.78]], from: 1097, to: 1099, status: 'approx' }
          ]
        },
        quiz: [
          Q('Who called for the First Crusade?', 'Pope Urban II', 'Saladin', 'Charlemagne'),
          Q('Who was attacked first, in Germany?', 'Jewish communities', 'Vikings', 'Mongols'),
          Q('What had the Byzantine emperor asked for?', 'Hired soldiers', 'A new pope', 'A fleet of ships from Egypt')
        ],
        src: [W('First_Crusade'), W('Siege_of_Jerusalem_(1099)'), W('Rhineland_massacres'), W('Crusades')]
      },
      {
        id: 'medieval-saladin', title: 'Neighbours, Saladin and the wrong city', year: 1099, yearTo: 1291, lat: 32.926, lon: 35.084,
        text: [
          'The crusaders set up four small states along the coast of today\'s Turkey, Syria, Lebanon and Israel. They were always few. Between wars there were truces, shared markets and even friendships. The Syrian noble Usama ibn Munqidh hunted with some of them and left funny, scornful stories about Frankish medicine and manners.',
          'Then a Kurdish commander named Saladin joined Egypt and Syria under his rule. In 1187 he crushed the crusader army at Hattin and took Jerusalem. He did not repeat the massacre of 1099. People could buy their freedom, though thousands who could not pay were enslaved.',
          'Europe sent more armies. The Third Crusade, with Richard of England, won back the coast but not Jerusalem. The Fourth never arrived: in debt to Venice, it ended up looting Constantinople in 1204, the largest Christian city in the world. Many Orthodox Christians have not forgotten it.',
          'The last big crusader city, Acre, fell in 1291. In Europe the Crusades were long told as adventure. In the Middle East many see them as invasion. Historians today read both sets of sources together.'
        ],
        pic: 'pics/medieval-krak.webp',
        quiz: [
          Q('What happened at Hattin in 1187?', 'Saladin beat the crusader army', 'The pope was captured', 'Peace was signed'),
          Q('Which city did the Fourth Crusade sack?', 'Constantinople', 'Jerusalem', 'Cairo'),
          Q('Which city was the last big crusader stronghold?', 'Acre', 'Antioch', 'Rome')
        ],
        src: [W('Saladin'), W('Siege_of_Jerusalem_(1187)'), W('Fourth_Crusade'), W('Usama_ibn_Munqidh'), W('Crusades')]
      },
      {
        id: 'medieval-kingdoms', title: 'England, France and a hundred years of argument', year: 1066, yearTo: 1453, lat: 50.914, lon: 0.488,
        text: [
          'In 1066 William of Normandy, great-great-great-grandson of a Viking, crossed the Channel and beat King Harold near Hastings. England got French-speaking lords. That is why the animal in the field is a cow (an English farmer\'s word), and on the plate it is beef (a French diner\'s word).',
          'It also got a puzzle. The king of England was now a lord in France too, and owed loyalty to the French king. Two centuries of quarrels followed. One king who lost most of those lands and taxed hard for wars, John, was forced by his barons to seal Magna Carta at Runnymede in 1215. It said the king too must obey the law. The pope cancelled it within weeks. It was reissued, and the idea stuck.',
          'From 1337 to 1453 the two crowns fought the Hundred Years\' War. England won the famous battles and lost the war. Joan of Arc, a farmer\'s daughter of about seventeen, turned the tide at Orleans in 1429 and was burned at Rouen two years later.',
          'By the end each side had started to feel like a nation, mostly by disliking the other one.'
        ],
        pic: 'pics/medieval-bayeux.webp',
        quiz: [
          Q('Why does English use "cow" and "beef"?', 'Farmers spoke English and lords spoke French', 'A printing error', 'The Vikings ate no meat'),
          Q('What was the key idea of Magna Carta?', 'The king must obey the law', 'Everyone can vote', 'No more taxes'),
          Q('Who won the Hundred Years\' War?', 'France', 'England', 'Spain')
        ],
        src: [W('Norman_Conquest'), W('Magna_Carta'), W('Hundred_Years%27_War'), W('Joan_of_Arc')]
      },
      {
        id: 'medieval-towns', title: 'Cathedrals, universities and a club of merchants', year: 1088, yearTo: 1400, lat: 53.87, lon: 10.686,
        text: [
          'After 1000 the weather was kind, ploughs were better and harvests grew. Europe\'s population more than doubled in three centuries. Towns filled, and they competed.',
          'One way was upwards. Pointed arches and outside supports, called flying buttresses, let builders swap thick walls for coloured glass. In 1311 Lincoln Cathedral is said to have reached 525 feet. If so, it was the first building to beat the Great Pyramid in about 3,800 years.',
          'Another way was thinking. Students in Bologna (traditional date 1088) and teachers in Paris banded together to defend their rights, and the word for such a guild was universitas.',
          'In the north, merchants formed their own power without a king. The Hanseatic League linked nearly 200 towns around the Baltic and North Sea, with Lubeck in the lead and offices in London, Bruges, Bergen and Novgorod. They sold salt, herring, dried cod, furs, timber and cloth, and could go to war when a king annoyed them.'
        ],
        pic: 'pics/medieval-lubeck.webp',
        chart: {
          type: 'bar', title: 'Tallest of their day (reported heights)', unit: 'feet',
          x: ['Great Pyramid (new)', 'Lincoln Cathedral 1311', 'Strasbourg Cathedral 1439', 'Hagia Sophia'], y: [481, 525, 466, 182],
          src: W('List_of_tallest_structures_built_before_the_20th_century')
        },
        overlay: {
          type: 'lines', label: 'Main Hanseatic sea route (simplified)', parts: [
            { name: 'Novgorod to Lubeck', line: [[31.28, 58.52], [28, 59.8], [24.75, 59.45], [18.3, 57.64], [14.5, 55], [10.69, 53.87]], from: 1200, to: 1500, status: 'approx' },
            { name: 'Lubeck by Hamburg to Bruges and London', line: [[10.69, 53.87], [9.99, 53.55], [7, 53.9], [3.22, 51.21], [1.2, 51.6], [-0.09, 51.51]], from: 1200, to: 1500, status: 'approx' },
            { name: 'Lubeck to Bergen', line: [[10.69, 53.87], [10.9, 55.5], [10.6, 57.8], [7, 57.8], [5.0, 59], [5.32, 60.39]], from: 1250, to: 1500, status: 'approx' }
          ]
        },
        quiz: [
          Q('What did flying buttresses make possible?', 'Big windows', 'Flying machines', 'Flat roofs'),
          Q('What was the Hanseatic League?', 'A network of trading towns', 'An order of monks', 'A royal family'),
          Q('What did universitas first mean?', 'A guild of teachers or students', 'A big library', 'The universe')
        ],
        src: [W('Hanseatic_League'), W('Lincoln_Cathedral'), W('Medieval_university'), W('Medieval_demography'), W('List_of_tallest_structures_built_before_the_20th_century')]
      },
      {
        id: 'medieval-east', title: 'The big countries you forgot: Poland and Lithuania', year: 1226, yearTo: 1466, lat: 54.683, lon: 25.283,
        text: [
          'Slide to 1400 and find what was probably the largest state in Europe. It is not France. It is Lithuania, joined to Poland by a marriage in 1386, and reaching nearly to the Black Sea.',
          'Lithuanians were the last people in Europe whose rulers were still officially pagan. That gave the Teutonic Knights, a German crusading order, an excuse to keep attacking them. The knights had built their own state on the Baltic coast, run from Malbork, the largest castle in the world by land area.',
          'In 1386 Grand Duke Jogaila became Christian, married Jadwiga, the young ruler of Poland, and became king of both lands. In 1410 the joint army smashed the knights at Grunwald, in one of the biggest battles of the Middle Ages.',
          'Poland also let Jews settle with legal protection at a time when England, France and later Spain drove them out. For centuries it was home to the largest Jewish community in the world.'
        ],
        pic: 'pics/medieval-malbork.webp',
        quiz: [
          Q('What joined Poland and Lithuania?', 'A royal marriage', 'A tunnel', 'A crusade'),
          Q('Who lost at Grunwald in 1410?', 'The Teutonic Knights', 'The Mongols', 'The Ottomans'),
          Q('Malbork is famous for its...', 'huge castle', 'silver mine', 'lighthouse')
        ],
        src: [W('Grand_Duchy_of_Lithuania'), W('Teutonic_Order'), W('Battle_of_Grunwald'), W('Malbork_Castle'), W('History_of_the_Jews_in_Poland')]
      },
      {
        id: 'medieval-black-death', title: 'The Black Death and the raise that followed', year: 1346, yearTo: 1353, lat: 38.194, lon: 15.554,
        text: [
          'In the mid-1340s plague broke out among troops besieging the port of Caffa in Crimea. In October 1347 ships from the Black Sea docked at Messina in Sicily. Within three years the disease had walked across nearly all of Europe, North Africa and the Middle East.',
          'It is a bacterium, usually passed on by fleas. People then had no idea. Between 30 and 60 percent of Europeans died, and around a third of people in the Middle East. Look at England in the chart. It took well over two centuries to climb back.',
          'Frightened people looked for someone to blame. Rumour said that Jews had poisoned the wells. They were dying of plague like everyone else, but hundreds of communities were attacked. In Strasbourg alone up to 2,000 people were murdered in February 1349.',
          'For the survivors the world had changed. With so few hands left, workers could ask for more, and in much of western Europe serfdom, being tied to a lord\'s land, faded. In parts of eastern Europe lords tightened it instead.'
        ],
        pic: 'pics/medieval-black-death.webp',
        chart: {
          type: 'line', title: 'People in England', unit: 'million people',
          x: ['1086', '1290', '1348', '1351', '1377', '1400', '1450', '1541', '1600'],
          y: [1.71, 4.75, 4.81, 2.6, 2.5, 2.08, 1.9, 2.83, 4.12],
          src: ['https://ourworldindata.org/grapher/population-of-england-millennium.csv', W('Demography_of_England')]
        },
        overlay: {
          type: 'lines', label: 'How the plague spread (simplified)', parts: [
            { name: '1347', line: [[35.38, 45.03], [28.98, 41.01], [24, 36.5], [15.55, 38.19]], from: 1347, to: 1347, status: 'approx' },
            { name: '1347 to Egypt', line: [[28.98, 41.01], [27, 36], [29.9, 31.2], [31.24, 30.04]], from: 1347, to: 1348, status: 'approx' },
            { name: '1348', line: [[15.55, 38.19], [8.93, 44.41], [5.37, 43.3], [2.35, 48.86], [-2.46, 50.61], [-0.13, 51.51]], from: 1348, to: 1348, status: 'approx' },
            { name: '1349', line: [[-0.13, 51.51], [5.32, 60.39]], from: 1349, to: 1349, status: 'approx' },
            { name: '1350-1353', line: [[5.32, 60.39], [10.69, 53.87], [18.65, 54.35], [28.33, 57.82], [37.62, 55.75]], from: 1350, to: 1353, status: 'approx' }
          ]
        },
        quiz: [
          Q('Where did the plague ships land in Italy in 1347?', 'Messina', 'Venice', 'Naples'),
          Q('What share of Europeans died?', 'Between 30 and 60 percent', 'About 5 percent', 'Over 90 percent'),
          Q('Who was falsely blamed?', 'Jewish communities', 'Vikings', 'Sailors from Iceland'),
          Q('Why did wages rise for many workers later on?', 'There were far fewer workers', 'Gold was found', 'Kings ordered it')
        ],
        src: [W('Black_Death'), W('Consequences_of_the_Black_Death'), W('Black_Death_in_England'), W('Demography_of_England'), W('Strasbourg_massacre')]
      },
      {
        id: 'medieval-maps', title: 'How they pictured the world', year: 1300, yearTo: 1459, lat: 52.054, lon: -2.716,
        text: [
          'The simplest medieval world map is a circle with a T inside. Asia fills the top half, Europe is bottom left, Africa bottom right, and the bars of the T are the Nile, the Don and the Mediterranean. East is on top, because that is where people placed Eden. In Latin east is oriens, and that is where we get "to orient yourself".',
          'A big mappa mundi, a "cloth of the world", is a story in picture form. The one in Hereford Cathedral, from about 1300 and over five feet tall, has Jerusalem in the centre, Noah\'s Ark, a labyrinth, and people with faces in their chests at the far edge. A larger one, from Ebstorf in Germany, burned in an air raid in 1943.',
          'They did not think the Earth was flat. Educated people knew it was a ball. These maps show meaning, not distance.',
          'Sailors needed something else. From the late 1200s portolan charts drew the Mediterranean coast with startling accuracy, harbour by harbour, covered in lines for compass directions. And around 1450 the monk Fra Mauro in Venice listened to travellers, put south on top, moved Jerusalem off-centre because the facts required it, and showed sea all the way round Africa. He was right, decades before anyone in Europe had proved it.'
        ],
        pic: 'pics/medieval-hereford-map.webp',
        chart: {
          type: 'timeline', title: 'From meaning to measuring (about when)', unit: 'year',
          x: ['Ebstorf map', 'First portolan charts', 'Hereford map', 'Catalan Atlas', 'Fra Mauro map'],
          y: [1237, 1290, 1300, 1375, 1450],
          src: W('Mappa_mundi')
        },
        quiz: [
          Q('What is at the top of a T and O map?', 'East', 'North', 'The Moon'),
          Q('What is at the centre of the Hereford map?', 'Jerusalem', 'London', 'Rome'),
          Q('What were portolan charts for?', 'Sailing from port to port', 'Praying', 'Collecting taxes'),
          Q('Did educated medieval people think the Earth was flat?', 'No', 'Yes', 'Only in England')
        ],
        src: [W('Mappa_mundi'), W('Hereford_Mappa_Mundi'), W('T_and_O_map'), W('Ebstorf_Map'), W('Portolan_chart'), W('Fra_Mauro_map'), W('Myth_of_the_flat_Earth')]
      }
    ],
    places: [
      P('Constantinople', 'Istanbul, Turkey', 41.012, 28.976, 527, 1492),
      P('Nicaea', 'Iznik, Turkey', 40.429, 29.72, 527, 1331),
      P('Thessalonica', 'Thessaloniki, Greece', 40.64, 22.936, 527, 1430),
      P('Ravenna', 'Ravenna, Italy', 44.416, 12.202, 540, 751),
      P('Mystras', 'near Sparta, Greece', 37.07, 22.37, 1249, 1460),
      P('Preslav', 'Veliki Preslav, Bulgaria', 43.14, 26.81, 893, 972),
      P('Tarnovo', 'Veliko Tarnovo, Bulgaria', 43.08, 25.65, 1185, 1393),
      P('Aachen', 'Aachen, Germany', 50.776, 6.084, 768, 1492),
      P('Rome', 'Rome, Italy', 41.893, 12.483, 527, 1492),
      P('Paris', 'Paris, France', 48.857, 2.352, 527, 1492),
      P('Lindisfarne', 'Holy Island, England', 55.68, -1.8, 635, 875),
      P('Hedeby (Haithabu)', 'near Schleswig, Germany', 54.491, 9.565, 770, 1066),
      P('Birka', 'near Stockholm, Sweden', 59.337, 17.545, 750, 975),
      P('Ribe', 'Ribe, Denmark', 55.327, 8.763, 710, 1492),
      P('Jelling', 'Jelling, Denmark', 55.756, 9.42, 935, 1000),
      P('Jorvik', 'York, England', 53.95, -1.083, 866, 954),
      P('Dyflin', 'Dublin, Ireland', 53.35, -6.26, 841, 1170),
      P('Nidaros', 'Trondheim, Norway', 63.44, 10.4, 997, 1492),
      P('Thingvellir', 'Thingvellir, Iceland', 64.256, -21.13, 930, 1492),
      P('Brattahlid', 'Qassiarsuk, Greenland', 61.156, -45.516, 985, 1450),
      P('Norse camp in Vinland', 'L\'Anse aux Meadows, Canada', 51.595, -55.531, 1000, 1030, 'certain', 'The site is certain. Whether it is the Vinland of the sagas, or a base on the way there, is debated.'),
      P('Holmgard (Novgorod)', 'Veliky Novgorod, Russia', 58.521, 31.276, 859, 1478),
      P('Kyiv', 'Kyiv, Ukraine', 50.45, 30.524, 862, 1362),
      P('Cordoba (Qurtuba)', 'Cordoba, Spain', 37.89, -4.78, 711, 1236),
      P('Seville (Ishbiliya)', 'Seville, Spain', 37.389, -5.995, 711, 1492),
      P('Toledo', 'Toledo, Spain', 39.867, -4.033, 527, 1492),
      P('Granada', 'Granada, Spain', 37.175, -3.6, 1013, 1492),
      P('Santiago de Compostela', 'Santiago, Spain', 42.883, -8.533, 814, 1492),
      P('Jerusalem', 'Jerusalem', 31.783, 35.217, 527, 1492),
      P('Acre', 'Acre, Israel', 32.926, 35.084, 1104, 1291),
      P('Antioch', 'Antakya, Turkey', 36.205, 36.182, 527, 1268),
      P('Edessa', 'Sanliurfa, Turkey', 37.15, 38.782, 527, 1144),
      P('Tripoli (crusader county)', 'Tripoli, Lebanon', 34.437, 35.834, 1109, 1289),
      P('Krak des Chevaliers', 'near Homs, Syria', 34.757, 36.295, 1142, 1271),
      P('Hattin', 'near Tiberias, Israel', 32.8, 35.44, 1187, 1187),
      P('Canterbury', 'Canterbury, England', 51.278, 1.077, 597, 1492),
      P('London', 'London, England', 51.507, -0.128, 527, 1492),
      P('Hastings', 'Battle, England', 50.914, 0.488, 1066, 1066, 'certain', 'The fighting was at the town now called Battle, about 6 miles inland.'),
      P('Runnymede', 'near Windsor, England', 51.444, -0.565, 1215, 1215),
      P('Cluny', 'Cluny, France', 46.434, 4.659, 910, 1492),
      P('Avignon', 'Avignon, France', 43.95, 4.808, 1309, 1377),
      P('Bologna', 'Bologna, Italy', 44.494, 11.343, 1088, 1492),
      P('Venice', 'Venice, Italy', 45.44, 12.332, 697, 1492),
      P('Genoa', 'Genoa, Italy', 44.407, 8.934, 1000, 1492),
      P('Florence', 'Florence, Italy', 43.771, 11.254, 1000, 1492),
      P('Messina', 'Messina, Sicily, Italy', 38.194, 15.554, 527, 1492),
      P('Caffa', 'Feodosia, Crimea', 45.03, 35.38, 1266, 1475),
      P('Lubeck', 'Lubeck, Germany', 53.87, 10.686, 1143, 1492),
      P('Bruges', 'Bruges, Belgium', 51.209, 3.224, 1128, 1492),
      P('Bergen', 'Bergen, Norway', 60.392, 5.323, 1070, 1492),
      P('Danzig', 'Gdansk, Poland', 54.348, 18.654, 997, 1492),
      P('Marienburg', 'Malbork, Poland', 54.04, 19.028, 1280, 1466),
      P('Krakow', 'Krakow, Poland', 50.061, 19.937, 965, 1492),
      P('Vilnius', 'Vilnius, Lithuania', 54.683, 25.283, 1323, 1492),
      P('Prague', 'Prague, Czechia', 50.088, 14.421, 870, 1492),
      P('Buda', 'Budapest, Hungary', 47.49, 19.03, 1247, 1492)
    ]
  });
})();
