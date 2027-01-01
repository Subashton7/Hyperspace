/* GEOGRAPHY textbook era: Silk Road, Islamic empires, Mongols, Indian Ocean and Africa's trading kingdoms. Own words; sources in src. */
(function () {
  const W = t => 'https://en.wikipedia.org/wiki/' + t;
  const P = (name, modern, lat, lon, from, to, status, note) => ({ name, modern, lat, lon, from, to, status: status || 'certain', ...(note ? { note } : {}) });
  const Q = (q, a, ...wrong) => ({ q, a, wrong });

  GEO.put('eras/silkroad', {
    id: 'silkroad', name: 'Silk Road, monsoon and gold', from: -138, to: 1591,
    view: { lat: 28, lon: 60, zoom: 2.6 },
    intro: 'Before ships linked every ocean, three great webs joined the Old World: camel trails across Central Asia, sailing routes across the Indian Ocean, and salt-for-gold caravans over the Sahara. Follow the goods and you meet Baghdad, the Mongols, Mali, Kilwa and Great Zimbabwe.',
    pages: [
      {
        id: 'silkroad-zhang-qian', title: 'The spy who found the west', year: -138, yearTo: -114, lat: 40.141, lon: 94.664,
        text: [
          'In 138 BC the Chinese emperor sent an officer named Zhang Qian west to find allies against the Xiongnu, the horse people who kept raiding the border. The Xiongnu caught him almost at once. He was held for ten years or more, married there, escaped and kept going west anyway.',
          'He found no allies. What he brought home was better: news. Far beyond the desert lay cities, vineyards, big fast horses and kingdoms still marked by Alexander the Great. China wanted those horses badly, and soon armies and traders were moving along the same string of oases.',
          'Nobody then called it the Silk Road. That name became popular through a German geographer in 1877. It was never one road either. Picture a net of tracks from well to well, forking north and south around the Taklamakan Desert.',
          'Very few people travelled all the way. Goods changed hands again and again, getting dearer at each stop.'
        ],
        pic: 'pics/silkroad-zhang-qian.webp',
        overlay: {
          type: 'lines', label: 'Main Silk Road branches (simplified)', parts: [
            { name: 'Chang\'an to Dunhuang', line: [[108.86, 34.31], [103.8, 36.06], [100.45, 38.93], [98.22, 39.8], [94.66, 40.14]], from: -120, to: 1450, status: 'approx' },
            { name: 'Northern branch to Kashgar', line: [[94.66, 40.14], [89.18, 42.95], [82.96, 41.72], [80.26, 41.17], [75.98, 39.45]], from: -100, to: 1450, status: 'approx' },
            { name: 'Southern branch to Kashgar', line: [[94.66, 40.14], [88.2, 39.0], [82.7, 37.06], [79.93, 37.1], [77.25, 38.41], [75.98, 39.45]], from: -100, to: 1450, status: 'approx' },
            { name: 'Kashgar to Baghdad', line: [[75.98, 39.45], [72.8, 40.53], [66.96, 39.65], [64.43, 39.78], [62.19, 37.66], [58.8, 36.21], [51.4, 35.6], [48.52, 34.8], [44.37, 33.32]], from: -100, to: 1450, status: 'approx' },
            { name: 'On to the Mediterranean', line: [[44.37, 33.32], [40.14, 35.3], [37.16, 36.2], [36.18, 36.21]], from: -100, to: 1450, status: 'approx' }
          ]
        },
        quiz: [
          Q('Why was Zhang Qian sent west?', 'To find allies against the Xiongnu', 'To sell silk to Rome', 'To find the sea'),
          Q('When did the name "Silk Road" become popular?', 'In the 1800s', 'In 138 BC', 'Under Genghis Khan'),
          Q('Most goods travelled the route...', 'passed from trader to trader', 'with one caravan all the way', 'by river boat')
        ],
        src: [W('Zhang_Qian'), W('Silk_Road'), 'https://education.nationalgeographic.org/resource/silk-road/']
      },
      {
        id: 'silkroad-cargo', title: 'What really travelled: ideas', year: 105, yearTo: 1390, lat: 39.655, lon: 66.976,
        text: [
          'The great middlemen were the Sogdians, whose cities included Samarkand. From around the 300s to the 700s Sogdian families settled in trading towns right across Asia, and their language was the one to learn if you wanted a deal.',
          'Silk, glass, spices and horses moved. So did the things nobody paid for. Buddhism walked from India to China along these tracks, with painted caves at Dunhuang to show for it. Christians, Manichaeans and Muslims used the same roads.',
          'The quiet giant was paper. The court official Cai Lun improved it in China around 105 AD. The famous story says Chinese prisoners taught it to Samarkand after the battle of Talas in 751. Finds show that paper was in the region decades earlier, so treat that as a good story, not a fact.',
          'Then watch it crawl west in the chart: Baghdad, Egypt, Morocco, Italy, Germany. Europe got it more than a thousand years after China. Without it there would have been no cheap printed books.'
        ],
        pic: 'pics/silkroad-mogao.webp',
        chart: {
          type: 'timeline', title: 'Paper-making travels west (about when)', unit: 'year',
          x: ['China', 'Samarkand (by tradition)', 'Baghdad', 'Egypt', 'Fez, Morocco', 'Fabriano, Italy', 'Nuremberg, Germany'],
          y: [105, 751, 793, 900, 1100, 1276, 1390],
          src: [W('History_of_paper'), W('Fabriano')]
        },
        quiz: [
          Q('Who were the great middlemen of the Silk Road?', 'The Sogdians', 'The Vikings', 'The Aztecs'),
          Q('Which religion spread from India to China along these routes?', 'Buddhism', 'Judaism', 'Shinto'),
          Q('Is the story that prisoners from Talas brought paper west proven?', 'No, paper was there earlier', 'Yes, they signed it', 'Yes, it was filmed')
        ],
        src: [W('Sogdia'), W('History_of_paper'), W('Cai_Lun'), W('Battle_of_Talas'), W('Mogao_Caves')]
      },
      {
        id: 'silkroad-aksum', title: 'Aksum, the African power on the Red Sea', year: 330, yearTo: 1200, lat: 14.117, lon: 38.733,
        text: [
          'Mani, a prophet from Persia in the 200s, listed the great powers of his time. There were four: Rome, Persia, China and Aksum. Most people today have never heard of the fourth. It lay in the highlands of Ethiopia and Eritrea, with a port at Adulis on the Red Sea.',
          'Aksum sold ivory and gold, sat on the route between Rome and India, and struck its own gold coins. Its kings raised carved stone pillars taller than a seven-storey building. Some still stand.',
          'In the 300s King Ezana became a Christian, making Aksum one of the first Christian kingdoms anywhere. You can watch it on his coins: the crescent and disc disappear and a cross takes their place.',
          'Trade moved away after the 600s and the centre of power shifted south. There, around 1200, builders at Lalibela carved eleven churches downwards into solid rock. People still pray in them today.'
        ],
        pic: 'pics/silkroad-aksum.webp',
        quiz: [
          Q('Where was Aksum?', 'Ethiopia and Eritrea', 'Morocco', 'Turkey'),
          Q('What changed on King Ezana\'s coins?', 'A cross replaced the crescent and disc', 'They became square', 'They showed a camel'),
          Q('What is special about the churches at Lalibela?', 'They are carved down into rock', 'They are made of ice', 'They float')
        ],
        src: [W('Kingdom_of_Aksum'), W('Ezana_of_Axum'), W('Lalibela'), W('Church_of_Saint_George,_Lalibela')]
      },
      {
        id: 'silkroad-islam', title: 'From Medina to the Atlantic in a lifetime', year: 622, yearTo: 750, lat: 24.47, lon: 39.61,
        text: [
          'In 622 Muhammad and his followers moved from Mecca to Medina. Muslims count their years from that journey, the Hijra. When he died in 632, most of Arabia followed him.',
          'The next hundred years redrew the map faster than almost anything before. Rome and Persia had just worn each other out in a long war. Arab armies took Syria, Iraq and Egypt within about ten years, then Iran, North Africa, Spain and the Indus valley. From 661 the Umayyad caliphs ran it all from Damascus. A caliph is the leader who follows Muhammad in governing the community.',
          'Ruling is not the same as converting. Christians, Jews and others kept their faiths and paid a special tax. In many of these countries it took centuries before most people were Muslim.',
          'The community also split over who should lead. Those who backed Ali, Muhammad\'s cousin and son-in-law, became the Shia. The larger group became the Sunni. The killing of Ali\'s son Husayn at Karbala in 680 is still mourned every year.'
        ],
        pic: 'pics/silkroad-great-mosque-damascus.webp',
        chart: {
          type: 'timeline', title: 'From Medina to Spain and Central Asia', unit: 'year',
          x: ['Move to Medina', 'Battle of Yarmouk (Syria)', 'Egypt taken', 'Kairouan founded', 'Into Spain', 'Battle of Talas'],
          y: [622, 636, 641, 670, 711, 751],
          src: W('Early_Muslim_conquests')
        },
        quiz: [
          Q('The Muslim calendar starts with...', 'the move from Mecca to Medina', 'the founding of Baghdad', 'the birth of Muhammad'),
          Q('Which two empires were worn out before the conquests?', 'Rome and Persia', 'China and India', 'Mali and Ghana'),
          Q('What first divided Sunni and Shia?', 'Who should lead the community', 'Which language to speak', 'Where to trade')
        ],
        src: [W('Early_Muslim_conquests'), W('Umayyad_Caliphate'), W('Battle_of_Karbala')]
      },
      {
        id: 'silkroad-baghdad', title: 'Baghdad, the round city', year: 762, yearTo: 1258, lat: 33.347, lon: 44.335,
        text: [
          'In 762 the caliph al-Mansur had a circle marked out beside the Tigris and built his capital inside it. Four gates pointed the way to four parts of the empire. He called it the City of Peace. Everyone else called it Baghdad.',
          'It became one of the largest cities on Earth. Scholars were paid well to translate Greek, Persian and Indian books into Arabic, then argue with them and improve them. Around 820 al-Khwarizmi wrote on solving equations there. His book title gave us the word algebra, and his own name became algorithm.',
          'Stories grew around the House of Wisdom, the caliphs\' library. How big it was, and how much of the translating happened inside it, is debated. The work itself is real, and Europe later learned from it through Spain and Sicily.',
          'In early 1258 a Mongol army took the city in under two weeks and killed the caliph. The Mongol commander put the dead at 200,000, and later at two million, which was surely a boast. Muslim writers gave very high figures too. Historians no longer think learning stopped that day, but Baghdad never led the world again.'
        ],
        pic: 'pics/silkroad-house-of-wisdom.webp',
        quiz: [
          Q('What shape was al-Mansur\'s Baghdad?', 'Round', 'A star', 'A long strip'),
          Q('Which word comes from the name al-Khwarizmi?', 'Algorithm', 'Alphabet', 'Almond'),
          Q('Who sacked Baghdad in 1258?', 'The Mongols', 'The Crusaders', 'The Ottomans')
        ],
        src: [W('Round_City_of_Baghdad'), W('House_of_Wisdom'), W('Al-Khwarizmi'), W('Siege_of_Baghdad')]
      },
      {
        id: 'silkroad-monsoon', title: 'Sailing by the season', year: 826, yearTo: 1500, lat: 12.8, lon: 60,
        text: [
          'The Indian Ocean has a timetable. For about half the year the wind blows from the south-west, towards India. Then it turns round and blows back. This is the monsoon, and sailors knew it by Roman times. Catch it right and Arabia to India takes a few weeks. Miss it and you wait for months.',
          'That waiting built cities. Sailors stuck in port for a season married, opened shops and put up mosques, temples and synagogues. Calicut, Aden, Hormuz, Malacca and Kilwa all became towns where a dozen languages were normal.',
          'In 1998 divers near the Indonesian island of Belitung found an Arabian-style ship from about 830, its planks sewn together with rope. It carried around 60,000 pieces of Chinese pottery. One bowl is dated to the year 826. That is mass production for export, twelve centuries ago.',
          'Note what is missing for most of this time: one power that owned the ocean. It was busy, sometimes pirate-ridden, and shared.'
        ],
        pic: 'pics/silkroad-dhow.webp',
        overlay: {
          type: 'lines', label: 'Monsoon trade routes (simplified)', parts: [
            { name: 'Basra to India', line: [[47.8, 30.5], [52.35, 27.3], [56.5, 26.8], [60, 24], [67, 20.5], [72.5, 18], [75.6, 11.3]], from: 750, to: 1500, status: 'approx' },
            { name: 'India to China', line: [[75.6, 11.3], [78, 7], [81, 5.6], [90, 6], [95.3, 6], [100.5, 3], [104, 1.2], [109.5, 11], [113.6, 21.5], [118.6, 24.6]], from: 750, to: 1500, status: 'approx' },
            { name: 'Arabia to East Africa', line: [[45.0, 12.7], [51.5, 12], [46.5, 2], [40.2, -3.2], [39.7, -6], [39.6, -8.9], [35.2, -20]], from: 800, to: 1500, status: 'approx' },
            { name: 'Aden to India', line: [[45.0, 12.7], [55, 14.5], [65, 14], [75.5, 11.2]], from: 100, to: 1500, status: 'approx' }
          ]
        },
        quiz: [
          Q('What is the monsoon?', 'A wind that changes direction with the season', 'A type of ship', 'A pirate king'),
          Q('What was the Belitung ship carrying?', 'About 60,000 pieces of Chinese pottery', 'Elephants', 'Roman soldiers'),
          Q('Why did port cities become so mixed?', 'Sailors had to wait months for the wind', 'Kings banned leaving', 'Ships were too small')
        ],
        src: [W('Indian_Ocean_trade'), W('Belitung_shipwreck'), W('Dhow')]
      },
      {
        id: 'silkroad-mongols', title: 'The largest land empire ever', year: 1206, yearTo: 1294, lat: 47.198, lon: 102.824,
        text: [
          'A boy named Temujin grew up hunted and hungry on the Mongolian grassland. In 1206, after years of war between the clans, a great meeting made him ruler of them all, with the title Genghis Khan.',
          'His riders each brought several horses, lived off the herds and could cover ground no other army could. He mixed the clans together in his units and promoted people for skill, not birth. Cities that gave up were usually spared and taxed. Cities that resisted were often destroyed, and fear did half the work.',
          'By 1294 the empire covered about 9 million square miles, the largest joined-up empire in history. It reached from Korea to Ukraine, though by then it was really four states run by rival cousins.',
          'How many died? You will see "40 million" everywhere. That number rests on shaky population guesses, and careful historians will not sign it. The safe answer is: millions, in China, Central Asia, Iran and Russia, and some regions took centuries to recover.'
        ],
        pic: 'pics/silkroad-genghis-khan.webp',
        chart: {
          type: 'bar', title: 'Size of the Mongol Empire', unit: 'million square miles',
          x: ['1206', '1227', '1294'], y: [1.5, 5.2, 9.1],
          src: W('Mongol_Empire')
        },
        overlay: {
          type: 'lines', label: 'Main Mongol campaigns (simplified)', parts: [
            { name: 'Into north China 1211-1215', line: [[102.82, 47.2], [108, 43], [112, 41], [116.4, 39.9]], from: 1211, to: 1215, status: 'approx' },
            { name: 'Into Central Asia and Iran 1219-1221', line: [[102.82, 47.2], [87, 47], [76, 44], [68.3, 42.85], [66.96, 39.65], [62.19, 37.66], [58.8, 36.21]], from: 1219, to: 1221, status: 'approx' },
            { name: 'Into Russia and Central Europe 1236-1242', line: [[68.3, 48], [55, 52], [45, 53], [40, 55.5], [30.5, 50.45], [19.94, 50.05], [19.05, 47.5]], from: 1236, to: 1242, status: 'approx' },
            { name: 'To Baghdad and Syria 1256-1260', line: [[66.96, 39.65], [58.8, 36.21], [48.5, 34.8], [44.37, 33.32], [37.16, 36.2], [35.36, 32.55]], from: 1256, to: 1260, status: 'approx' },
            { name: 'Into south China 1268-1279', line: [[116.4, 39.9], [112.1, 32], [114.3, 30.6], [120.17, 30.25], [113.1, 22.2]], from: 1268, to: 1279, status: 'approx' }
          ]
        },
        quiz: [
          Q('What was Genghis Khan\'s birth name?', 'Temujin', 'Kublai', 'Timur'),
          Q('The Mongol Empire was the largest...', 'joined-up land empire', 'sea empire', 'empire in the Americas'),
          Q('Why should you doubt the figure of 40 million dead?', 'It rests on weak population guesses', 'Nobody died', 'It was printed by the Mongols')
        ],
        src: [W('Mongol_Empire'), W('Genghis_Khan'), W('Destruction_under_the_Mongol_Empire')]
      },
      {
        id: 'silkroad-mongol-peace', title: 'Horse post, passports and plague', year: 1260, yearTo: 1347, lat: 42.358, lon: 116.185,
        text: [
          'Once the killing stopped, something odd happened: it became easier than ever to cross Asia. One family now held most of the road. Historians call it the Mongol Peace.',
          'The khans ran a horse post. Stations stood roughly every 20 to 40 miles with fresh horses, food and beds. Riders with official tablets could change horses and keep going. Merchants, envoys and friars used the system too.',
          'Marco Polo crossed to the court of Kublai Khan, grandson of Genghis. Kublai ruled China as the Yuan dynasty, with a summer palace at Shangdu, the "Xanadu" of the poem. Travellers went the other way as well: in the 1280s Rabban Bar Sauma, a monk from near Beijing, met the king of England in France.',
          'The same roads probably carried a killer. Plague lived in wild rodents in Central Asia. By 1346 it had reached the Black Sea, and the year after that it sailed for Europe. You will meet it again in the medieval part of this book.'
        ],
        pic: 'pics/silkroad-kublai.webp',
        quiz: [
          Q('How far apart were the horse post stations?', 'About 20 to 40 miles', 'About 1 mile', 'About 500 miles'),
          Q('Who was Kublai Khan?', 'Grandson of Genghis and ruler of China', 'A Persian poet', 'An admiral from Kilwa'),
          Q('What else used the roads besides traders?', 'Plague', 'Steam trains', 'Potatoes')
        ],
        src: [W('Pax_Mongolica'), W('Yam_(route)'), W('Kublai_Khan'), W('Shangdu'), W('Rabban_Bar_Sauma'), W('Silk_Road')]
      },
      {
        id: 'silkroad-swahili', title: 'The Swahili coast: cities of coral', year: 1000, yearTo: 1505, lat: -8.982, lon: 39.517,
        text: [
          'Run your finger down the coast of Kenya and Tanzania. Every few dozen miles there was once a trading town: Mogadishu, Malindi, Mombasa, Zanzibar, Kilwa. The people were Africans, speaking a Bantu language, Swahili, rich in words borrowed from Arabic. Most became Muslim.',
          'They built with blocks cut from coral, and set Chinese bowls into the plaster to show off. Gold from inland, ivory and timber went out. Cloth, beads and porcelain came in. Enslaved people were also sold, a trade that grew much larger in later centuries.',
          'Kilwa, a small island, got rich by controlling the gold that came up from Sofala. When the traveller Ibn Battuta visited in 1331 he called it one of the most beautiful towns in the world.',
          'In 1505 a Portuguese fleet sacked and burned Kilwa, two years before doing the same to Hormuz. The ruins, with a great domed mosque, are still there.'
        ],
        pic: 'pics/silkroad-kilwa.webp',
        quiz: [
          Q('What were the grand houses of Kilwa built from?', 'Coral', 'Granite', 'Ice'),
          Q('What kind of language is Swahili?', 'A Bantu language with many Arabic words', 'A dialect of Portuguese', 'A form of Chinese'),
          Q('Which traveller praised Kilwa in 1331?', 'Ibn Battuta', 'Marco Polo', 'Captain Cook')
        ],
        src: [W('Kilwa_Kisiwani'), W('Swahili_culture'), W('Indian_Ocean_trade')]
      },
      {
        id: 'silkroad-zimbabwe', title: 'Great Zimbabwe and the lie about it', year: 1100, yearTo: 1500, lat: -20.27, lon: 30.933,
        text: [
          'Where did Kilwa\'s gold come from? Much of it from the plateau inland, where the ancestors of today\'s Shona people ran a kingdom built on cattle and trade. Their capital had stone walls up to 36 feet high, with no mortar at all, only well-cut blocks stacked with a steady hand.',
          'Building went on from the 1000s to the 1400s. Beads from India and pottery from China have been dug up there, hundreds of miles from the sea.',
          'European settlers who saw it in the 1800s could not accept that Africans had built it. They credited the Queen of Sheba or the Phoenicians. The white government of Rhodesia even leaned on archaeologists to keep the truth quiet. The evidence was plain from early on, and by the 1950s experts agreed.',
          'In 1980 the new country took its name from the city. The carved stone bird found in the ruins is on its flag.'
        ],
        pic: 'pics/silkroad-great-zimbabwe.webp',
        chart: {
          type: 'bar', title: 'How many people lived there? Estimates changed', unit: 'people at its peak',
          x: ['Older estimate, high', 'Older estimate, low', 'Recent study, at most'], y: [20000, 18000, 10000],
          src: W('Great_Zimbabwe')
        },
        quiz: [
          Q('Who built Great Zimbabwe?', 'Ancestors of the Shona', 'The Phoenicians', 'The Portuguese'),
          Q('What holds the walls together?', 'Nothing but careful stacking', 'Cement', 'Iron bars'),
          Q('Which modern country is named after it?', 'Zimbabwe', 'Zambia', 'Zanzibar')
        ],
        src: [W('Great_Zimbabwe'), 'https://www.nationalgeographic.org/encyclopedia/great-zimbabwe/']
      },
      {
        id: 'silkroad-mali', title: 'Salt, gold and the books of Timbuktu', year: 1235, yearTo: 1591, lat: 16.773, lon: -2.999,
        text: [
          'West Africa had gold and needed salt. The Sahara had salt and no gold. Camels did the rest. Caravans averaged about a thousand animals, and the crossing took around two months. Kingdoms that taxed the trade grew rich: first Ghana, then Mali, then Songhai.',
          'Mali was founded by Sundiata around 1235. In 1324 its ruler Mansa Musa went on pilgrimage to Mecca and stopped in Cairo, giving away so much gold that writers there were still talking about it years later. The size of his load depends on who tells it, as the chart shows. No one counted at the time.',
          'Timbuktu grew from a camp near the Niger into a town of scholars. Families collected books on law, stars, medicine and poetry, and tens of thousands of these manuscripts survive. When extremists held the town in 2012-2013, local librarians smuggled most of them out.',
          'Songhai, ruled from Gao, was larger still. In 1591 a Moroccan army with guns crossed the desert and broke it at Tondibi. By then much of the gold was going to the coast, to European ships.'
        ],
        pic: 'pics/silkroad-mansa-musa.webp',
        chart: {
          type: 'bar', title: 'Mansa Musa\'s gold dust: 80 camels, but how much on each?', unit: 'pounds of gold',
          x: ['Lowest telling (50 lb each)', 'Middle of the two', 'Highest telling (300 lb each)'], y: [4000, 14000, 24000],
          src: W('Mansa_Musa')
        },
        overlay: {
          type: 'lines', label: 'Salt and gold routes over the Sahara (simplified)', parts: [
            { name: 'Western route: Sijilmasa, Taghaza, Oualata', line: [[-5.0, 34.04], [-4.28, 31.28], [-4.2, 23], [-7.02, 17.3], [-7.97, 15.76]], from: 800, to: 1591, status: 'approx' },
            { name: 'Taghaza to Timbuktu and Gao', line: [[-4.2, 23], [-3.0, 16.77], [-0.05, 16.27]], from: 1100, to: 1591, status: 'approx' },
            { name: 'Mansa Musa to Cairo 1324', line: [[-8.38, 11.38], [-7.02, 17.3], [-4.2, 23], [0.3, 27.9], [9.5, 30.1], [20, 30.5], [31.24, 30.04]], from: 1324, to: 1325, status: 'approx' }
          ]
        },
        quiz: [
          Q('What did West Africa want from the Sahara?', 'Salt', 'Gold', 'Ice'),
          Q('Which ruler amazed Cairo in 1324?', 'Mansa Musa', 'Sundiata', 'Saladin'),
          Q('What is Timbuktu famous for saving?', 'Old manuscripts', 'Dinosaur bones', 'Sunken ships')
        ],
        src: [W('Mali_Empire'), W('Mansa_Musa'), W('Trans-Saharan_trade'), W('Timbuktu'), W('Songhai_Empire'), W('Ghana_Empire')]
      },
      {
        id: 'silkroad-timur', title: 'Samarkand\'s blue domes', year: 1370, yearTo: 1449, lat: 39.655, lon: 66.976,
        text: [
          'Timur, known in Europe as Tamerlane, wanted to rebuild the empire of Genghis Khan. From 1370 he fought for 35 years without a real break: Iran, Russia, Delhi in 1398, Damascus, and the Ottoman sultan at Ankara in 1402. Towers of skulls marked his path.',
          'He was also a collector. From each ruined city he took the best tile-makers, weavers and builders home to Samarkand. So some of the loveliest buildings in Central Asia were made by people who had no choice.',
          'His grandson Ulugh Beg cared more for stars than for war. In the 1420s he built an observatory on a hill outside the city with a huge stone arc for measuring the sky. His star catalogue was the best of its century.',
          'After Timur, sea trade and new empires slowly turned the old caravan cities into quiet places. The roads never quite stopped, but the world\'s centre of gravity was moving to the coast.'
        ],
        pic: 'pics/silkroad-registan.webp',
        quiz: [
          Q('What was Timur\'s capital?', 'Samarkand', 'Baghdad', 'Delhi'),
          Q('What was his grandson Ulugh Beg known for?', 'Astronomy', 'Shipbuilding', 'Poetry about horses'),
          Q('How did Samarkand get its craftsmen?', 'They were taken from conquered cities', 'They answered an advert', 'They came by sea')
        ],
        src: [W('Timur'), W('Samarkand'), W('Ulugh_Beg_Observatory')]
      },
      {
        id: 'silkroad-maps', title: 'How they pictured the world', year: 1154, yearTo: 1375, lat: 38.116, lon: 13.361,
        text: [
          'In Palermo a Muslim scholar from Ceuta sat down with a Christian king. Roger II of Sicily wanted to know what the world really looked like, so Muhammad al-Idrisi spent about fifteen years questioning travellers and comparing their answers. In 1154 he finished a book of 70 joined maps. Roger had the world engraved on a silver disc as well, which was soon lost.',
          'Turn al-Idrisi\'s map the right way up and nothing fits, because south is at the top. That was normal for many Muslim mapmakers. There is no natural reason for north to be up. It is only a habit we got used to.',
          'Around 1074 Mahmud al-Kashgari drew a round map with the Turkic peoples in the middle, in his dictionary of their language. Every map puts its maker\'s own world at the centre.',
          'In the 1370s a Jewish mapmaker on Majorca, Cresques Abraham, painted the Catalan Atlas. Camels walk along the Silk Road, and down in West Africa a black king with a golden crown holds up a gold nugget. It is Mansa Musa, fifty years after his journey, famous as far as Spain.'
        ],
        pic: 'pics/silkroad-idrisi.webp',
        chart: {
          type: 'timeline', title: 'Maps of the trading world', unit: 'year',
          x: ['Al-Khwarizmi\'s book of places', 'Al-Kashgari\'s round map', 'Al-Idrisi\'s atlas', 'Catalan Atlas'],
          y: [833, 1074, 1154, 1375],
          src: W('Tabula_Rogeriana')
        },
        quiz: [
          Q('What is at the top of al-Idrisi\'s map?', 'South', 'North', 'Jerusalem'),
          Q('Who paid for al-Idrisi\'s work?', 'A Christian king of Sicily', 'The emperor of China', 'Mansa Musa'),
          Q('Who holds the gold nugget on the Catalan Atlas?', 'Mansa Musa', 'Genghis Khan', 'King Roger')
        ],
        src: [W('Tabula_Rogeriana'), W('Muhammad_al-Idrisi'), W('D%C4%ABw%C4%81n_Lugh%C4%81t_al-Turk'), W('Catalan_Atlas'), W('Al-Khwarizmi')]
      }
    ],
    places: [
      P('Dunhuang', 'Dunhuang, China', 40.141, 94.664, -111, 1400),
      P('Turfan', 'Turpan, China', 42.95, 89.182, -100, 1400),
      P('Khotan', 'Hotan, China', 37.101, 79.933, -100, 1006),
      P('Kashgar', 'Kashgar, China', 39.45, 75.983, -100, 1591),
      P('Samarkand', 'Samarkand, Uzbekistan', 39.655, 66.976, -329, 1591),
      P('Bukhara', 'Bukhara, Uzbekistan', 39.775, 64.429, -100, 1591),
      P('Merv', 'Mary, Turkmenistan', 37.663, 62.193, -138, 1221),
      P('Balkh (Bactra)', 'Balkh, Afghanistan', 36.758, 66.899, -329, 1220),
      P('Nishapur', 'Nishapur, Iran', 36.213, 58.796, 260, 1221),
      P('Otrar', 'near Shymkent, Kazakhstan', 42.851, 68.303, 600, 1500),
      P('Mecca', 'Mecca, Saudi Arabia', 21.422, 39.826, 570, 1591),
      P('Medina (Yathrib)', 'Medina, Saudi Arabia', 24.47, 39.61, 570, 1591),
      P('Damascus', 'Damascus, Syria', 33.513, 36.292, -138, 1591),
      P('Basra', 'Basra, Iraq', 30.515, 47.81, 638, 1591),
      P('Baghdad', 'Baghdad, Iraq', 33.347, 44.335, 762, 1591),
      P('Siraf', 'Bandar Siraf, Iran', 27.666, 52.346, 700, 1055),
      P('Fustat', 'Old Cairo, Egypt', 30.005, 31.238, 641, 1168),
      P('Cairo', 'Cairo, Egypt', 30.044, 31.236, 969, 1591),
      P('Kairouan', 'Kairouan, Tunisia', 35.683, 10.1, 670, 1591),
      P('Fez', 'Fez, Morocco', 34.043, -5.003, 789, 1591),
      P('Isfahan', 'Isfahan, Iran', 32.653, 51.675, 642, 1591),
      P('Tabriz', 'Tabriz, Iran', 38.074, 46.296, 791, 1591),
      P('Karakorum', 'Kharkhorin, Mongolia', 47.198, 102.824, 1220, 1388),
      P('Khanbaliq (Dadu)', 'Beijing, China', 39.933, 116.4, 1271, 1368),
      P('Shangdu (Xanadu)', 'Inner Mongolia, China', 42.358, 116.185, 1256, 1369),
      P('Sarai', 'near Astrakhan, Russia', 47.17, 47.43, 1242, 1395, 'approx', 'Capital of the Golden Horde. There may have been an old and a new Sarai; this is the Selitrennoye site.'),
      P('Trebizond', 'Trabzon, Turkey', 41.005, 39.722, 1204, 1461),
      P('Hormuz', 'Hormuz Island, Iran', 27.07, 56.46, 1300, 1591),
      P('Aden', 'Aden, Yemen', 12.8, 45.03, -100, 1591),
      P('Calicut', 'Kozhikode, India', 11.25, 75.77, 1034, 1591),
      P('Muziris', 'near Kodungallur, India', 10.16, 76.2, -100, 1341, 'approx', 'Roman-era port; digs at Pattanam are the best candidate.'),
      P('Cambay', 'Khambhat, India', 22.3, 72.62, 900, 1591),
      P('Malacca', 'Malacca, Malaysia', 2.189, 102.251, 1400, 1591),
      P('Aksum', 'Axum, Ethiopia', 14.117, 38.733, 100, 960),
      P('Adulis', 'near Zula, Eritrea', 15.264, 39.661, -138, 700),
      P('Roha (Lalibela)', 'Lalibela, Ethiopia', 12.036, 39.046, 1137, 1591),
      P('Mogadishu', 'Mogadishu, Somalia', 2.039, 45.342, 900, 1591),
      P('Malindi', 'Malindi, Kenya', -3.219, 40.117, 850, 1591),
      P('Mombasa', 'Mombasa, Kenya', -4.05, 39.667, 900, 1591),
      P('Kilwa', 'Kilwa Kisiwani, Tanzania', -8.982, 39.517, 900, 1591),
      P('Sofala', 'Sofala, Mozambique', -20.15, 34.73, 900, 1591, 'approx', 'The coast has moved and the old port is under water.'),
      P('Mapungubwe', 'Limpopo, South Africa', -22.19, 29.24, 1075, 1300),
      P('Great Zimbabwe', 'near Masvingo, Zimbabwe', -20.27, 30.933, 1000, 1550),
      P('Koumbi Saleh (Ghana)', 'south-east Mauritania', 15.756, -7.971, 800, 1240, 'approx', 'Usually seen as the capital of Ghana, also called Wagadu.'),
      P('Sijilmasa', 'near Rissani, Morocco', 31.28, -4.28, 757, 1393),
      P('Taghaza', 'northern Mali', 23.6, -5.0, 900, 1591, 'approx', 'Salt-mine town whose houses were built of salt blocks.'),
      P('Walata', 'Oualata, Mauritania', 17.298, -7.024, 1100, 1591),
      P('Niani', 'Niani, Guinea', 11.38, -8.384, 1235, 1450, 'disputed', 'One candidate for the capital of Mali. The real site is still argued about.'),
      P('Timbuktu', 'Timbuktu, Mali', 16.773, -2.999, 1100, 1591),
      P('Djenne', 'Djenne, Mali', 13.9, -4.55, 800, 1591),
      P('Gao', 'Gao, Mali', 16.267, -0.05, 800, 1591),
      P('Palermo', 'Palermo, Sicily, Italy', 38.116, 13.361, 831, 1591)
    ]
  });
})();
