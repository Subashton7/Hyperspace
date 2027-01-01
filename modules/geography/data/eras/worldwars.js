/* GEOGRAPHY textbook era: the two world wars, 1914-1945. Own words; sources in src. */
(function () {
  const W = t => 'https://en.wikipedia.org/wiki/' + t;
  const H = t => 'https://encyclopedia.ushmm.org/content/en/article/' + t;
  const P = (name, modern, lat, lon, from, to, status, note) => ({ name, modern, lat, lon, from, to, status: status || 'certain', ...(note ? { note } : {}) });
  const Q = (q, a, ...wrong) => ({ q, a, wrong });

  GEO.put('eras/worldwars', {
    id: 'worldwars', name: 'The world wars', from: 1914, to: 1945,
    view: { lat: 48, lon: 25, zoom: 2.4 },
    intro: 'Thirty-one years, two wars, and a map that was torn up twice. Empires that had stood for centuries vanished in four years. Move the slider one year at a time through 1918 to 1923 and 1938 to 1945, and watch the borders jump. This part contains hard history, told plainly.',
    pages: [
      {
        id: 'worldwars-start', title: 'Two shots in Sarajevo', year: 1914, lat: 43.858, lon: 18.429,
        text: [
          'On 28 June 1914 the heir to the Austro-Hungarian throne, Franz Ferdinand, was driving through Sarajevo. His driver took a wrong turn and stopped, right in front of Gavrilo Princip, a 19-year-old Bosnian Serb who wanted the South Slavs free of Austria. He fired twice.',
          'One murder became a world war because the great powers had tied themselves together in advance. Austria-Hungary blamed Serbia. Russia stood by Serbia, Germany by Austria, France by Russia. Germany\'s plan for France ran through neutral Belgium, and that brought in Britain. It took five weeks.',
          'Whose fault was it? Historians have argued for over a century. Most put heavy weight on Germany and Austria-Hungary, who chose to risk a big war. Others stress that everyone gambled.',
          'Millions marched off thinking it would be short. Look at the map before you slide on: the German, Austro-Hungarian, Russian and Ottoman empires cover half of it. None of them would live to see 1923.'
        ],
        pic: 'pics/worldwars-sarajevo.webp',
        quiz: [
          Q('Where was Franz Ferdinand shot?', 'Sarajevo', 'Vienna', 'Berlin'),
          Q('Why did Britain join the war?', 'Germany marched through neutral Belgium', 'Its king was shot', 'Russia attacked it'),
          Q('How many great empires had disappeared by 1923?', 'Four', 'None', 'Ten')
        ],
        src: [W('Assassination_of_Archduke_Franz_Ferdinand'), W('World_War_I'), W('Causes_of_World_War_I')]
      },
      {
        id: 'worldwars-trenches', title: 'A line that would not move', year: 1914, yearTo: 1918, lat: 50.016, lon: 2.697,
        text: [
          'The German army came close to Paris, was stopped at the river Marne, and both sides dug in. By the end of 1914 a double line of trenches ran all the way from the North Sea to Switzerland. For over three years it hardly shifted.',
          'Why? Machine guns, barbed wire and railways. A defender could bring up fresh men by train faster than an attacker could walk across the mud.',
          'On 1 July 1916, the first day on the Somme, the British army lost 57,470 men, over 19,000 of them dead. It is still the worst day in its history. Verdun, that same year, went on for ten months. Gas, tanks and aeroplanes were all tried.',
          'In the east the front was longer and looser, and swung back and forth across hundreds of miles of Poland, Ukraine and the Carpathians. Between 9 and 11 million soldiers died in the war, and at least 6 million civilians.'
        ],
        pic: 'pics/worldwars-trench.webp',
        overlay: {
          type: 'lines', label: 'The fronts at the end of 1915 (simplified)', parts: [
            { name: 'Western Front', line: [[2.75, 51.13], [2.89, 50.85], [2.8, 50.3], [2.65, 50.0], [2.85, 49.55], [3.4, 49.4], [4.05, 49.25], [5.38, 49.2], [5.55, 48.9], [6.1, 48.9], [7.0, 48.2], [7.1, 47.5]], from: 1914, to: 1918, status: 'approx' },
            { name: 'Eastern Front', line: [[24.0, 57.0], [25.6, 56.3], [26.5, 55.9], [26.6, 54.5], [26.0, 53.1], [26.1, 52.1], [25.5, 51.0], [25.4, 49.5], [26.2, 48.3]], from: 1915, to: 1917, status: 'approx' },
            { name: 'Italian Front', line: [[10.5, 46.5], [10.9, 45.9], [11.6, 45.9], [12.2, 46.6], [13.4, 46.5], [13.6, 45.9], [13.6, 45.75]], from: 1915, to: 1917, status: 'approx' }
          ]
        },
        quiz: [
          Q('Where did the Western Front run?', 'From the North Sea to Switzerland', 'From Rome to Berlin', 'Along the Rhine'),
          Q('What favoured the defenders?', 'Machine guns, wire and railways', 'Better horses', 'The weather'),
          Q('What is 1 July 1916 remembered for?', 'The first day on the Somme', 'The armistice', 'The first flight')
        ],
        src: [W('Western_Front_(World_War_I)'), W('First_day_on_the_Somme'), W('Battle_of_Verdun'), W('World_War_I_casualties')]
      },
      {
        id: 'worldwars-world', title: 'Why it was a world war', year: 1914, yearTo: 1918, lat: 40.237, lon: 26.277,
        text: [
          'European empires fought with the whole planet. Over a million Indian soldiers served overseas. West Africans fought for France at Verdun, and Chinese, Vietnamese and Egyptian labourers dug, loaded and buried. In East Africa over 100,000 porters died, mostly of disease and hunger, and famine killed far more villagers. They are missing from most monuments.',
          'In April 1915 British, French, Australian and New Zealand troops landed at Gallipoli to knock the Ottoman Empire out. They clung to the cliffs for eight months and left. For Australia and New Zealand the day of the landing is still a national day of memory. For Turkey it made the name of an officer called Mustafa Kemal, later Ataturk.',
          'In Arabia, Britain promised Arab leaders independence if they rose against the Ottomans. In May 1916 it also secretly agreed with France to share out the same region: the Sykes-Picot agreement. In 1917 it promised support for a Jewish national home in Palestine. Three promises, one piece of land.',
          'That tangle has never been fully undone.'
        ],
        pic: 'pics/worldwars-gallipoli.webp',
        overlay: {
          type: 'lines', label: 'The Sykes-Picot line of 1916 (simplified)', parts: [
            { name: 'French zone to the north, British to the south', line: [[35.1, 33.1], [36.0, 32.7], [38.8, 33.4], [41.0, 34.4], [42.4, 35.6], [44.0, 36.1], [45.4, 36.0]], from: 1916, to: 1918, status: 'approx' }
          ]
        },
        quiz: [
          Q('What happened at Gallipoli?', 'A failed landing against the Ottoman Empire', 'A peace treaty', 'A sea battle won by Japan'),
          Q('What was the Sykes-Picot agreement?', 'A secret plan to divide Ottoman lands', 'A trade deal for tea', 'A truce at Christmas'),
          Q('Roughly how many Indian soldiers served overseas?', 'Over a million', '13,000', 'None')
        ],
        src: [W('Gallipoli_campaign'), W('Sykes%E2%80%93Picot_Agreement'), W('Indian_Army_during_World_War_I'), W('East_African_campaign_(World_War_I)'), W('Balfour_Declaration')]
      },
      {
        id: 'worldwars-1915', title: 'The Armenian genocide', year: 1915, yearTo: 1917, lat: 35.333, lon: 40.15,
        text: [
          'Armenians had lived in what is now eastern Turkey for well over two thousand years. They were Christians in the Ottoman Empire, about two million people before the war.',
          'On 24 April 1915 the government arrested hundreds of Armenian writers, teachers and leaders in Constantinople. Over the next two years men were mostly shot near their homes. Women, children and old people were marched south into the Syrian desert towards Deir ez-Zor, with little food or water, and attacked on the way. Others were taken into Muslim homes by force.',
          'Around one million died. Estimates run from 600,000 to 1.5 million. Assyrian and Greek Christians were killed in large numbers as well.',
          'Nearly all historians of the subject, and more than 30 countries, call this a genocide: an attempt to destroy a people. The Turkish government accepts that many Armenians died but rejects that word, and describes wartime relocation. The lawyer Raphael Lemkin, who invented the term genocide in the 1940s, had this case in mind.'
        ],
        pic: 'pics/worldwars-armenian-orphans.webp',
        quiz: [
          Q('Where were the deportees marched?', 'Into the Syrian desert', 'To the Arctic', 'To Greece'),
          Q('What does "genocide" mean?', 'An attempt to destroy a people', 'A civil war', 'A famine'),
          Q('What date do Armenians mark each year?', '24 April', '11 November', '1 May')
        ],
        src: [W('Armenian_genocide'), H('the-armenian-genocide-1915-16-overview')]
      },
      {
        id: 'worldwars-1917', title: '1917: revolution, America and a deadly cold', year: 1917, yearTo: 1920, lat: 59.95, lon: 30.317,
        text: [
          'By early 1917 Russia had lost millions of men and its cities were short of bread. In March crowds and mutinous soldiers in Petrograd, now St Petersburg, brought down the tsar. In November Lenin\'s Bolsheviks took power, promising peace, land and bread. It is called the October Revolution because Russia still used an older calendar.',
          'Lenin bought peace by giving up Poland, the Baltic lands and Ukraine at Brest-Litovsk. Then a civil war broke out that killed more Russians than the world war had.',
          'In April 1917 the United States came in on the Allied side, partly because German submarines were sinking its ships. Fresh American troops tipped the balance. Germany asked for a ceasefire, and the guns stopped at 11 in the morning on 11 November 1918.',
          'By then something worse was going round. The flu of 1918-1920 infected about a third of all people alive and killed perhaps 25 to 50 million, more than the war. It was named Spanish flu only because neutral Spain\'s newspapers were free to write about it.'
        ],
        pic: 'pics/worldwars-petrograd.webp',
        chart: {
          type: 'bar', title: 'War and flu, low and high estimates', unit: 'million deaths',
          x: ['First World War, low', 'First World War, high', 'Flu, low', 'Flu, high'], y: [15, 22, 25, 50],
          src: [W('World_War_I_casualties'), W('Spanish_flu')]
        },
        quiz: [
          Q('Why is it called Spanish flu?', 'Spain\'s press reported it freely', 'It began in Madrid', 'It came from bulls'),
          Q('What did the Bolsheviks promise?', 'Peace, land and bread', 'A new tsar', 'Victory'),
          Q('When did the fighting in the west stop?', '11 November 1918', '1 July 1916', '28 June 1919')
        ],
        src: [W('October_Revolution'), W('Russian_Revolution'), W('Treaty_of_Brest-Litovsk'), W('Spanish_flu'), W('World_War_I')]
      },
      {
        id: 'worldwars-borders', title: 'Drawing new countries with a ruler', year: 1919, yearTo: 1923, lat: 48.805, lon: 2.12,
        text: [
          'Now slide from 1914 to 1923. New on the map: Finland, Estonia, Latvia, Lithuania, Poland, Czechoslovakia, Austria and Hungary as small separate states, and a kingdom of South Slavs later named Yugoslavia. Ireland won its own state in 1922.',
          'The peacemakers in Paris talked about every people ruling itself. In practice they could not draw lines round peoples who lived mixed together, and they punished the losers. By the Treaty of Versailles Germany lost about 13 percent of its land, all its colonies, and had to accept blame and pay. Hungary lost over two thirds of its land. Millions woke up as minorities in someone else\'s country.',
          'The Ottoman lands became "mandates": Syria and Lebanon under France, Iraq, Palestine and Transjordan under Britain. Nobody there had voted for that.',
          'Mustafa Kemal\'s Turks fought and tore up their treaty. The new one, at Lausanne in 1923, gave Turkey today\'s borders and moved about 1.6 million people by force: Christians to Greece, Muslims to Turkey.'
        ],
        pic: 'pics/worldwars-versailles.webp',
        chart: {
          type: 'timeline', title: 'Six years of new borders', unit: 'year',
          x: ['Finland leaves Russia', 'Poland returns', 'Treaty of Versailles', 'Treaty of Trianon', 'Irish Free State', 'Treaty of Lausanne'], y: [1917, 1918, 1919, 1920, 1922, 1923],
          src: [W('Treaty_of_Versailles'), W('Treaty_of_Trianon'), W('Treaty_of_Lausanne'), W('Irish_Free_State'), W('Independence_of_Finland')]
        },
        quiz: [
          Q('Which country lost over two thirds of its land?', 'Hungary', 'France', 'Italy'),
          Q('What was a mandate?', 'A land run by an outside power for the League of Nations', 'A free republic', 'A tax'),
          Q('Which of these was a new country after the war?', 'Czechoslovakia', 'Portugal', 'Switzerland')
        ],
        src: [W('Treaty_of_Versailles'), W('Treaty_of_Trianon'), W('Treaty_of_Lausanne'), W('Population_exchange_between_Greece_and_Turkey'), W('Territorial_evolution_of_Germany')]
      },
      {
        id: 'worldwars-dictators', title: 'How democracies lost', year: 1922, yearTo: 1939, lat: 48.138, lon: 11.575,
        text: [
          'Mussolini took power in Italy in 1922. He called his movement fascism: nation above all, one leader, violence as a virtue. In Germany Adolf Hitler added a racist fantasy, in which Jews were to blame for everything. At first few people voted for him.',
          'Then the world economy crashed in 1929. By 1932 about six million Germans had no work. The Nazis became the largest party, and in January 1933 conservative politicians made Hitler chancellor, sure that they could control him. Within months other parties were banned.',
          'In the Soviet Union, Stalin forced farmers into collective farms. The famine of 1932-1933 killed millions, most of all in Ukraine, where it is called the Holodomor. Ukraine and many other countries call it a genocide. Others argue it was a crime aimed at peasants in general.',
          'From 1935 the map started moving. Italy invaded Ethiopia. Germany marched into the Rhineland, and in 1938 took Austria and part of Czechoslovakia while Britain and France looked for peace. In Spain, army rebels with German and Italian bombers destroyed Guernica in 1937 and won the civil war.'
        ],
        pic: 'pics/worldwars-guernica-ruins.webp',
        chart: {
          type: 'line', title: 'Votes for the Nazi party in German elections', unit: 'percent',
          x: ['1928', '1930', 'July 1932', 'Nov 1932', 'March 1933'], y: [2.6, 18.3, 37.3, 33.1, 43.9],
          src: W('Nazi_Party')
        },
        quiz: [
          Q('What helped the Nazis grow from 1930?', 'The economic crash', 'A good harvest', 'Winning a war'),
          Q('How did Hitler become chancellor?', 'He was appointed by politicians who thought they could control him', 'He won 90 percent of the vote', 'He led a successful revolt'),
          Q('Which country did Italy invade in 1935?', 'Ethiopia', 'France', 'Egypt')
        ],
        src: [W('Adolf_Hitler%27s_rise_to_power'), W('Nazi_Party'), W('Holodomor'), W('Second_Italo-Ethiopian_War'), W('Bombing_of_Guernica')]
      },
      {
        id: 'worldwars-china', title: 'The war that started in 1937', year: 1931, yearTo: 1945, lat: 32.038, lon: 118.737,
        text: [
          'Ask someone in China when the Second World War began and you may well hear 1937. Japan had already taken Manchuria, in the north-east, in 1931. In July 1937 it launched a full invasion.',
          'In December Japanese troops took the capital, Nanjing. Over some six weeks they murdered prisoners and civilians and raped tens of thousands of women and girls. A tribunal after the war put the dead at over 200,000. China\'s official figure is 300,000. Many recent studies say between 100,000 and 200,000. A small group in Japan still denies it, against a mass of evidence that includes Japanese soldiers\' diaries.',
          'The Chinese government moved about 750 miles west, up the Yangtze, to Chongqing and fought on for eight years, through bombing, famine and one of the largest waves of refugees ever seen.',
          'Between 14 and 20 million Chinese people died. By holding down most of Japan\'s army, China changed the course of the war everywhere else.'
        ],
        pic: 'pics/worldwars-shanghai.webp',
        chart: {
          type: 'bar', title: 'Deaths in the Second World War, middle of the range', unit: 'million people',
          x: ['Soviet Union (20-27)', 'China (14-20)', 'Germany (6.9-7.4)', 'Poland (5.9-6)', 'Dutch East Indies (3-4)', 'Japan (2.5-3.1)', 'India (2.2-3.1)', 'Yugoslavia (1-1.7)', 'France (0.6)', 'UK (0.45)', 'USA (0.42)'],
          y: [23.5, 17, 7.15, 5.95, 3.5, 2.8, 2.65, 1.35, 0.6, 0.45, 0.42],
          src: W('World_War_II_casualties')
        },
        quiz: [
          Q('When did Japan launch its full invasion of China?', '1937', '1941', '1914'),
          Q('Where did China\'s government move?', 'Chongqing', 'Shanghai', 'Hong Kong'),
          Q('Which two countries lost the most people in the war?', 'The Soviet Union and China', 'The USA and Britain', 'France and Italy')
        ],
        src: [W('Second_Sino-Japanese_War'), W('Nanjing_Massacre'), W('World_War_II_casualties')]
      },
      {
        id: 'worldwars-europe', title: 'Hitler\'s war, from Warsaw to Stalingrad', year: 1939, yearTo: 1943, lat: 48.715, lon: 44.532,
        text: [
          'In August 1939 two sworn enemies, Nazi Germany and the Soviet Union, signed a pact, with a secret page that shared out eastern Europe. On 1 September Germany invaded Poland. Two and a half weeks later the Soviets came in from the other side. Poland disappeared from the map, as it had from 1795 to 1918.',
          'In 1940 Denmark, Norway, the Netherlands, Belgium and France fell in about ten weeks. Britain, with its empire, held out under the bombs.',
          'On 22 June 1941 more than 3.8 million men invaded the Soviet Union. Hitler wanted land for German settlers, and planned for tens of millions of people there to starve. Leningrad was surrounded for 872 days. An estimated 1.5 million died, most of hunger and cold, while the city\'s orchestra still played.',
          'The army got to the suburbs of Moscow and to the Volga at Stalingrad. There, in February 1943, a whole German army surrendered after months of fighting from room to room. From then on the line moved west. In 1941 and 1942 some four fifths of the German army was fighting on this one front.'
        ],
        pic: 'pics/worldwars-stalingrad.webp',
        overlay: {
          type: 'lines', label: 'The eastern front, year by year (simplified)', parts: [
            { name: 'June 1941', line: [[21.1, 55.7], [22.8, 54.4], [23.65, 52.08], [24.0, 50.6], [23.0, 49.5], [26.5, 48.2], [28.2, 45.5]], from: 1941, to: 1941, status: 'approx' },
            { name: 'December 1941', line: [[30.3, 59.8], [31.5, 59.0], [33, 57.2], [37, 56.4], [37.5, 55.2], [37.5, 53.5], [37.2, 51], [38.2, 48.5], [38.9, 47.2]], from: 1941, to: 1942, status: 'approx' },
            { name: 'November 1942', line: [[30.3, 59.8], [31.5, 59.0], [33, 57.2], [35, 55.5], [36.5, 53.5], [39.2, 51.6], [42.5, 49.6], [44.5, 48.7], [45.5, 46], [44.6, 43.6], [39, 44.1]], from: 1942, to: 1943, status: 'approx' },
            { name: 'June 1944', line: [[28.2, 59.4], [28.3, 57.8], [30.2, 55.5], [30.9, 54.3], [29, 52.3], [25, 51.5], [25.2, 49], [28.5, 47.2], [30.3, 46.2]], from: 1944, to: 1944, status: 'approx' },
            { name: 'January 1945', line: [[21.5, 55.2], [22.5, 54], [21.2, 52.4], [21.7, 50.5], [20.5, 49], [19.2, 48], [18, 46.5]], from: 1945, to: 1945, status: 'approx' }
          ]
        },
        quiz: [
          Q('Who invaded Poland in September 1939?', 'Germany and the Soviet Union', 'Only Italy', 'Britain and France'),
          Q('How long was Leningrad besieged?', '872 days', '30 days', '10 years'),
          Q('Where did a whole German army surrender in February 1943?', 'Stalingrad', 'Paris', 'Dunkirk')
        ],
        src: [W('Molotov%E2%80%93Ribbentrop_Pact'), W('Invasion_of_Poland'), W('Operation_Barbarossa'), W('Siege_of_Leningrad'), W('Battle_of_Stalingrad'), W('Hunger_Plan')]
      },
      {
        id: 'worldwars-holocaust', title: 'The Holocaust', year: 1933, yearTo: 1945, lat: 50.036, lon: 19.178,
        text: [
          'In 1933 about 9.5 million Jews lived in Europe: shopkeepers in Salonica, professors in Vienna, farmers in Ukraine, almost a third of the people of Warsaw. By 1945 two out of every three had been murdered by Nazi Germany and those who helped it. Six million people.',
          'It came step by step. First laws, boycotts and insults. Then, in November 1938, burning synagogues. After 1939, walled ghettos where people starved. From June 1941 shooting squads followed the army east. At Babyn Yar in Kyiv they killed 33,771 people in two days. About two million Jews were shot, town by town, often with neighbours watching.',
          'From late 1941 the Nazis built places whose only purpose was killing, in occupied Poland: Chelmno, Belzec, Sobibor, Treblinka and Auschwitz-Birkenau. Trains brought families from as far as Norway and Greece. Around a million Jews were murdered at Auschwitz alone.',
          'The Nazis also murdered some 3.3 million Soviet prisoners of war, about 1.8 million non-Jewish Poles, at least 250,000 Roma, and 250,000 or more disabled people.',
          'People resisted, in the Warsaw ghetto, in Sobibor and Treblinka, in the forests, and by hiding diaries and archives so that we would know. Some neighbours hid them at the risk of their lives. Most people looked away. We know all this from the killers\' own papers, from survivors, and from the ground itself.'
        ],
        pic: 'pics/worldwars-auschwitz-gate.webp',
        chart: {
          type: 'bar', title: 'How six million Jewish people were murdered', unit: 'people (approximate)',
          x: ['Killing centres', 'Mass shootings', 'Ghettos and camps (800,000-1 million)', 'Other violence (at least)'], y: [2700000, 2000000, 900000, 250000],
          src: H('documenting-numbers-of-victims-of-the-holocaust-and-nazi-persecution')
        },
        quiz: [
          Q('How many Jewish people were murdered in the Holocaust?', 'Six million', 'Sixty thousand', 'Six hundred thousand'),
          Q('Where were the five main killing centres?', 'In occupied Poland', 'In France', 'In Spain'),
          Q('How do we know what happened?', 'Nazi documents, survivors and physical remains', 'Only from one diary', 'Only from newspapers of the time')
        ],
        src: [H('introduction-to-the-holocaust'), H('documenting-numbers-of-victims-of-the-holocaust-and-nazi-persecution'), H('jewish-population-of-europe-in-1933-population-data-by-country'), W('Auschwitz_concentration_camp'), W('Babi_Yar')]
      },
      {
        id: 'worldwars-pacific', title: 'War across an ocean', year: 1941, yearTo: 1945, lat: 21.365, lon: -157.95,
        text: [
          'Japan\'s war in China needed oil, rubber and metal. The colonies of South-East Asia had them, and the US fleet stood in the way. On 7 December 1941 Japanese planes attacked Pearl Harbor in Hawaii. Within months Japan held Hong Kong, the Philippines, Malaya, Indonesia and Burma. At Singapore about 80,000 British, Indian and Australian troops surrendered to a smaller force. The spell of European power in Asia broke that day and never returned.',
          'In June 1942 American codebreakers read Japan\'s plan for Midway, and four Japanese aircraft carriers were sunk. After that the Allies hopped from island to island towards Japan. On the mainland the Indian army stopped Japan at Imphal and Kohima in 1944.',
          'In Bengal, war, hoarding and bad British decisions turned a food shortage into a famine. Between 800,000 and 3.8 million people died in 1943-1944.',
          'On 6 August 1945 one American bomb destroyed Hiroshima, and on 9 August a second one Nagasaki. Together they killed 150,000 to 246,000 people, most of them civilians. The Soviet Union attacked as well, and Japan surrendered. Was the bomb needed to end the war, or not? People who know every document still disagree.'
        ],
        pic: 'pics/worldwars-hiroshima.webp',
        overlay: {
          type: 'lines', label: 'Furthest reach of Japan, 1942 (simplified)', parts: [
            { name: 'Edge of Japanese control, west and south', line: [[96.5, 27.5], [92.5, 21], [92.5, 11], [94.5, 4], [104, -8.5], [116, -10.5], [128, -10], [141, -8.5], [151, -10], [160, -10.5], [172, -3]], from: 1942, to: 1943, status: 'approx' },
            { name: 'Edge of Japanese control, east and north', line: [[172, -3], [175, 10], [168, 20], [168, 35], [173, 52.9]], from: 1942, to: 1943, status: 'approx' }
          ]
        },
        quiz: [
          Q('Why did Japan attack South-East Asia?', 'For oil, rubber and metal', 'For gold mines in Hawaii', 'To reach India\'s temples'),
          Q('Which battle in June 1942 turned the Pacific war?', 'Midway', 'Waterloo', 'Verdun'),
          Q('Which two cities were hit by atomic bombs?', 'Hiroshima and Nagasaki', 'Tokyo and Osaka', 'Kyoto and Nara')
        ],
        src: [W('Pacific_War'), W('Attack_on_Pearl_Harbor'), W('Fall_of_Singapore'), W('Battle_of_Midway'), W('Bengal_famine_of_1943'), W('Atomic_bombings_of_Hiroshima_and_Nagasaki'), W('Battle_of_Kohima')]
      },
      {
        id: 'worldwars-end', title: 'The end, and everyone on the move', year: 1944, yearTo: 1945, lat: 49.34, lon: -0.6,
        text: [
          'On 6 June 1944 nearly 160,000 Allied troops landed in Normandy in one day, the largest landing from the sea in history. Two weeks later, in Belarus, the Soviet army launched an even bigger attack and destroyed 28 German divisions. The two sides squeezed Germany from west and east.',
          'Hitler killed himself on 30 April 1945. Germany surrendered in May, on the 8th by western clocks and the 9th in Moscow, which is why Russia celebrates a day later.',
          'At Yalta and Potsdam the winners moved borders again. Poland was lifted up and set down about 125 miles further west: it lost land to the Soviet Union and gained land from Germany. About 12 million Germans fled or were driven out of eastern Europe. So were many Poles and Ukrainians. After 1945 the peoples on the map matched the borders far better than before, because the people had been moved instead of the lines.',
          'New things came from the ruins as well: the United Nations, trials for war crimes at Nuremberg, and a Universal Declaration of Human Rights. Most of the world\'s colonies started asking what the fight for freedom had been for.'
        ],
        pic: 'pics/worldwars-normandy.webp',
        overlay: {
          type: 'lines', label: 'Poland moves west (simplified)', parts: [
            { name: 'Polish eastern border before the war', line: [[26.6, 55.7], [27.5, 54.2], [27.2, 52.2], [26.3, 50.4], [26.3, 48.6], [24.9, 47.8]], from: 1921, to: 1939, status: 'approx' },
            { name: 'Polish eastern border after the war', line: [[22.8, 54.36], [23.9, 53.2], [23.65, 52.08], [23.6, 51.5], [24.1, 50.6], [22.7, 49.6], [22.56, 49.09]], from: 1945, to: 1945, status: 'approx' },
            { name: 'New western border (Oder and Neisse)', line: [[14.25, 53.9], [14.4, 53.2], [14.1, 52.8], [14.65, 52.1], [14.7, 51.5], [15.0, 51.1], [14.82, 50.87]], from: 1945, to: 1945, status: 'approx' }
          ]
        },
        quiz: [
          Q('What happened to Poland in 1945?', 'It was shifted to the west', 'It doubled in size', 'It became an island'),
          Q('Why does Russia mark victory on 9 May?', 'It was already after midnight in Moscow', 'It won a day later in Japan', 'A spelling mistake'),
          Q('About how many Germans fled or were expelled from the east?', '12 million', '12,000', 'One million')
        ],
        src: [W('Normandy_landings'), W('Operation_Bagration'), W('Yalta_Conference'), W('Flight_and_expulsion_of_Germans_(1944%E2%80%931950)'), W('Nuremberg_trials')]
      },
      {
        id: 'worldwars-maps', title: 'How they pictured the world', year: 1914, yearTo: 1944, lat: 51.507, lon: -0.128,
        text: [
          'In wartime a map can be a weapon. Around 1877 the British artist Fred Rose drew Russia as a huge octopus with its arms round its neighbours. By the First World War everyone had an octopus: in a French poster of 1917 it is Prussia, spreading over the map of Europe.',
          'German mapmakers between the wars used a quieter trick. Their maps showed Germany ringed by thick black arrows, or surrounded by tiny countries stuffed with bombers. The facts could be correct while the picture lied. One famous map showed little Czechoslovakia as a threat, with circles for how far its planes could fly.',
          'Look for the tools: which colour is "ours", what sits in the middle, how fat are the arrows, what has been left out? The same tricks are used now, on television and in your feed.',
          'War also taught people to see differently. In the 1940s the American artist Richard Edes Harrison drew the world from unusual sides and refused to put north always at the top. Others put the North Pole in the centre. Suddenly the USA and Russia were neighbours over the ice. Planes and, soon, missiles would fly that way. The United Nations put a map centred on the pole on its flag.'
        ],
        pic: 'pics/worldwars-serio-map.webp',
        quiz: [
          Q('Which animal did propaganda maps love?', 'The octopus', 'The rabbit', 'The horse'),
          Q('What makes a map propaganda?', 'It is made to push you to a conclusion', 'It has colours', 'It is printed'),
          Q('What is at the centre of the United Nations flag?', 'The North Pole', 'New York', 'The equator')
        ],
        src: [W('Cartographic_propaganda'), W('Richard_Edes_Harrison'), W('Flag_of_the_United_Nations')]
      }
    ],
    places: [
      P('Sarajevo', 'Sarajevo, Bosnia and Herzegovina', 43.856, 18.413, 1914, 1945),
      P('Ypres', 'Ieper, Belgium', 50.851, 2.885, 1914, 1918),
      P('Verdun', 'Verdun, France', 49.16, 5.383, 1914, 1918),
      P('The Somme', 'near Albert, France', 50.002, 2.652, 1916, 1918),
      P('Compiegne', 'Compiegne, France', 49.414, 2.822, 1918, 1940),
      P('Versailles', 'Versailles, France', 48.805, 2.12, 1919, 1920),
      P('Tannenberg', 'Stebark, Poland', 53.5, 20.13, 1914, 1914),
      P('Przemysl', 'Przemysl, Poland', 49.783, 22.784, 1914, 1915),
      P('Caporetto', 'Kobarid, Slovenia', 46.247, 13.58, 1915, 1917),
      P('Jutland', 'North Sea, off Denmark', 56.7, 5.9, 1916, 1916, 'approx', 'A sea battle spread over a wide area.'),
      P('Petrograd / Leningrad', 'St Petersburg, Russia', 59.95, 30.317, 1914, 1945),
      P('Brest-Litovsk', 'Brest, Belarus', 52.085, 23.657, 1914, 1945),
      P('Gallipoli', 'Gelibolu, Turkey', 40.237, 26.277, 1915, 1916),
      P('Constantinople', 'Istanbul, Turkey', 41.012, 28.976, 1914, 1930),
      P('Smyrna', 'Izmir, Turkey', 38.42, 27.14, 1914, 1922),
      P('Deir ez-Zor', 'Deir ez-Zor, Syria', 35.333, 40.15, 1915, 1916),
      P('Kut', 'Kut, Iraq', 32.515, 45.819, 1915, 1917),
      P('Aqaba', 'Aqaba, Jordan', 29.532, 35.006, 1917, 1918),
      P('Tanga', 'Tanga, Tanzania', -5.067, 39.1, 1914, 1916),
      P('Tsingtao', 'Qingdao, China', 36.117, 120.4, 1914, 1922),
      P('Mukden', 'Shenyang, China', 41.803, 123.428, 1931, 1945),
      P('Nanking', 'Nanjing, China', 32.061, 118.779, 1927, 1945),
      P('Chungking', 'Chongqing, China', 29.55, 106.507, 1937, 1945),
      P('Addis Ababa', 'Addis Ababa, Ethiopia', 9.036, 38.752, 1935, 1941),
      P('Guernica', 'Gernika, Spain', 43.317, -2.677, 1937, 1937),
      P('Madrid', 'Madrid, Spain', 40.417, -3.703, 1936, 1939),
      P('Munich', 'Munich, Germany', 48.138, 11.575, 1919, 1945),
      P('Danzig', 'Gdansk, Poland', 54.348, 18.654, 1920, 1945),
      P('Warsaw', 'Warsaw, Poland', 52.23, 21.011, 1914, 1945),
      P('Dunkirk', 'Dunkerque, France', 51.038, 2.376, 1940, 1940),
      P('London', 'London, England', 51.507, -0.128, 1914, 1945),
      P('Vichy', 'Vichy, France', 46.13, 3.43, 1940, 1944),
      P('El Alamein', 'El Alamein, Egypt', 30.833, 28.95, 1942, 1942),
      P('Monte Cassino', 'Cassino, Italy', 41.49, 13.814, 1944, 1944),
      P('Murmansk', 'Murmansk, Russia', 68.967, 33.083, 1916, 1945),
      P('Stalingrad', 'Volgograd, Russia', 48.709, 44.515, 1925, 1945),
      P('Kursk', 'Kursk, Russia', 51.737, 36.187, 1943, 1943),
      P('Babyn Yar', 'Kyiv, Ukraine', 50.471, 30.449, 1941, 1943),
      P('Auschwitz', 'Oswiecim, Poland', 50.036, 19.178, 1940, 1945),
      P('Treblinka', 'Treblinka, Poland', 52.631, 22.053, 1942, 1943),
      P('Sobibor', 'Sobibor, Poland', 51.447, 23.594, 1942, 1943),
      P('Theresienstadt', 'Terezin, Czechia', 50.511, 14.151, 1941, 1945),
      P('Dachau', 'Dachau, Germany', 48.27, 11.468, 1933, 1945),
      P('Pearl Harbor', 'Hawaii, USA', 21.362, -157.954, 1941, 1945),
      P('Midway', 'Midway Atoll, USA', 28.207, -177.35, 1942, 1942),
      P('Bataan', 'Bataan, Philippines', 14.68, 120.45, 1942, 1942),
      P('Singapore', 'Singapore', 1.3, 103.8, 1942, 1945),
      P('Kohima', 'Nagaland, India', 25.667, 94.119, 1944, 1944),
      P('Guadalcanal', 'Solomon Islands', -9.59, 160.235, 1942, 1943),
      P('Darwin', 'Darwin, Australia', -12.438, 130.841, 1942, 1943),
      P('Iwo Jima', 'Iwo To, Japan', 24.78, 141.32, 1945, 1945),
      P('Okinawa', 'Okinawa, Japan', 26.483, 127.95, 1945, 1945),
      P('Hiroshima', 'Hiroshima, Japan', 34.391, 132.452, 1945, 1945),
      P('Nagasaki', 'Nagasaki, Japan', 32.75, 129.88, 1945, 1945),
      P('Omaha Beach', 'Normandy, France', 49.37, -0.88, 1944, 1944),
      P('Yalta', 'Yalta, Crimea', 44.499, 34.155, 1945, 1945),
      P('Potsdam', 'Potsdam, Germany', 52.401, 13.059, 1945, 1945),
      P('Nuremberg', 'Nuremberg, Germany', 49.454, 11.078, 1933, 1945)
    ]
  });
})();
