/* GEOGRAPHY textbook era: the Cold War and the end of the colonies, 1945-1995. Own words; sources in src. */
(function () {
  const W = t => 'https://en.wikipedia.org/wiki/' + t;
  const P = (name, modern, lat, lon, from, to, status, note) => ({ name, modern, lat, lon, from, to, status: status || 'certain', ...(note ? { note } : {}) });
  const Q = (q, a, ...wrong) => ({ q, a, wrong });

  GEO.put('eras/coldwar', {
    id: 'coldwar', name: 'The Cold War and independence', from: 1945, to: 1995,
    view: { lat: 25, lon: 30, zoom: 1.5 },
    intro: 'Two stories run side by side here. In one, the United States and the Soviet Union stare at each other with enough bombs to end everything. In the other, which touched far more people, the colonies of Asia and Africa become countries. In 1945 the United Nations had 51 members. By 1994 it had 185.',
    pages: [
      {
        id: 'coldwar-germany', title: 'One Germany becomes two', year: 1945, yearTo: 1961, lat: 52.517, lon: 13.383,
        text: [
          'In 1945 the winners cut Germany into four zones: American, British, French and Soviet. Berlin lay deep inside the Soviet zone and was cut in four as well. It was meant to be temporary.',
          'The allies fell out fast. Stalin\'s troops stayed in eastern Europe and put communist governments in power. In 1948 the Soviets blocked all roads and railways to West Berlin. American and British planes flew in food and coal for almost a year, until the Soviets gave up. In 1949 the split became official: West Germany and East Germany.',
          'East Germans could still walk to the West through Berlin, and some 3.5 million left, a fifth of the population, many of them doctors and engineers. So on 13 August 1961 the East sealed the border with wire, and then a wall. It ran all the way round West Berlin. At least 136 people died trying to get across.',
          'A quick memory aid for the old map: West Berlin was an island, 100 miles inside East Germany.'
        ],
        pic: 'pics/coldwar-berlin-wall.webp',
        overlay: {
          type: 'lines', label: 'The Iron Curtain (simplified)', parts: [
            { name: 'Through Germany and round Czechoslovakia and Hungary', line: [[10.9, 53.95], [10.6, 53.2], [11.5, 52.95], [10.95, 52.2], [10.6, 51.6], [10.1, 50.8], [11.2, 50.35], [12.1, 50.3], [12.7, 49.4], [13.8, 48.8], [14.9, 48.95], [16.9, 48.7], [17.1, 48.1], [16.5, 47.5], [16.1, 46.9]], from: 1946, to: 1989, status: 'approx' },
            { name: 'North of Greece', line: [[20.0, 39.7], [21.0, 40.6], [22.9, 41.35], [26.3, 41.7], [28.0, 42.0]], from: 1949, to: 1989, status: 'approx' },
            { name: 'Berlin airlift, north corridor', line: [[10.0, 53.6], [13.29, 52.56]], from: 1948, to: 1949, status: 'approx' },
            { name: 'Berlin airlift, south corridor', line: [[8.57, 50.03], [13.4, 52.47]], from: 1948, to: 1949, status: 'approx' }
          ]
        },
        quiz: [
          Q('Where was Berlin?', 'Deep inside East Germany', 'On the border', 'In West Germany'),
          Q('Why was the Berlin Wall built?', 'To stop East Germans leaving', 'To keep out the sea', 'To stop tanks'),
          Q('How did West Berlin survive the blockade?', 'By supplies flown in', 'By tunnels', 'By eating grass')
        ],
        src: [W('Berlin_Blockade'), W('Berlin_Wall'), W('Iron_Curtain'), W('Allied-occupied_Germany')]
      },
      {
        id: 'coldwar-india', title: 'A line through India', year: 1947, yearTo: 1971, lat: 31.55, lon: 74.344,
        text: [
          'India had struggled for freedom for decades, with Gandhi\'s marches as its best known face. By 1945 Britain was broke and wanted to leave. The Muslim League wanted a separate country. Congress wanted one India. They did not agree, and Britain settled on a partition.',
          'The border was drawn by Cyril Radcliffe, a British lawyer who had never been to India. He had about five weeks. It cut Punjab and Bengal in two, and was published two days after independence. Millions went to bed not knowing which country they lived in.',
          'Between 12 and 20 million people fled, Muslims one way, Hindus and Sikhs the other. Neighbours killed each other. Estimates of the dead run from 200,000 to two million. The fate of Kashmir was left open, and India and Pakistan have fought over it ever since.',
          'Pakistan was born in two halves, 1,000 miles apart. In 1971 the eastern half broke away after a brutal war. Some ten million people fled to India, and between 300,000 and three million died. The new country called itself Bangladesh.'
        ],
        pic: 'pics/coldwar-partition.webp',
        chart: {
          type: 'bar', title: 'Partition of India: how many were uprooted?', unit: 'million people',
          x: ['Low estimate', 'High estimate', 'Fled from East Pakistan in 1971'], y: [12, 20, 10],
          src: [W('Partition_of_India'), W('Bangladesh_Liberation_War')]
        },
        overlay: {
          type: 'lines', label: 'The borders of 1947 (simplified)', parts: [
            { name: 'India and West Pakistan', line: [[68.2, 23.7], [71.0, 24.4], [70.2, 25.7], [69.6, 27.0], [72.0, 28.2], [73.4, 29.9], [74.6, 31.1], [75.3, 32.3]], from: 1947, to: 1995, status: 'approx' },
            { name: 'India and East Pakistan', line: [[89.0, 21.7], [88.9, 23.2], [88.7, 24.3], [88.0, 24.7], [88.5, 26.4], [89.8, 26.0], [89.8, 25.3], [92.4, 25.0], [91.2, 24.0], [91.4, 23.1], [92.3, 23.7], [92.6, 21.3]], from: 1947, to: 1995, status: 'approx' }
          ]
        },
        quiz: [
          Q('Which two regions were cut in half in 1947?', 'Punjab and Bengal', 'Kerala and Goa', 'Assam and Delhi'),
          Q('What was odd about Pakistan until 1971?', 'It was in two parts, 1,000 miles apart', 'It had no capital', 'It was an island'),
          Q('What is East Pakistan called now?', 'Bangladesh', 'Nepal', 'Myanmar')
        ],
        src: [W('Partition_of_India'), W('Radcliffe_Line'), W('Bangladesh_Liberation_War'), W('Kashmir_conflict')]
      },
      {
        id: 'coldwar-middle-east', title: 'One land, two peoples, and a canal', year: 1947, yearTo: 1979, lat: 31.777, lon: 35.234,
        text: [
          'Jews and Arabs both had deep roots in Palestine, and both had been promised something there. After the Holocaust the push for a Jewish state became urgent. In November 1947 the United Nations voted to split the land in two. Jewish leaders accepted. Arab leaders refused, saying that outsiders could not give away a land where most people were Arab.',
          'Israel declared independence on 14 May 1948, and armies from the neighbouring Arab states attacked. Israel won and ended up with more land than the plan had given it. Around 700,000 Palestinians fled or were driven from their homes and were not let back. Israelis remember 1948 as the War of Independence. Palestinians call it the Nakba, the catastrophe. In the years that followed, hundreds of thousands of Jews left or were forced out of Arab countries, and most came to Israel.',
          'In the war of June 1967 Israel took the West Bank, Gaza, the Golan Heights and Sinai. It gave Sinai back to Egypt for a peace treaty in 1979. The rest is still at the heart of the conflict.',
          'In 1956 Egypt\'s president Nasser took over the Suez Canal. Britain, France and Israel attacked, and the Americans and Soviets both told them to stop. They did. It showed everyone who was now in charge, and who was not.'
        ],
        pic: 'pics/coldwar-suez.webp',
        quiz: [
          Q('What do Palestinians call the events of 1948?', 'The Nakba, the catastrophe', 'The Armistice', 'The Long March'),
          Q('Who took over the Suez Canal in 1956?', 'Egypt', 'France', 'The United Nations'),
          Q('What did Israel return to Egypt after the 1979 peace?', 'Sinai', 'The Golan Heights', 'Cairo')
        ],
        src: [W('1948_Arab%E2%80%93Israeli_War'), W('United_Nations_Partition_Plan_for_Palestine'), W('Nakba'), W('Jewish_exodus_from_the_Muslim_world'), W('Six-Day_War'), W('Suez_Crisis')]
      },
      {
        id: 'coldwar-korea', title: 'China turns red, Korea is cut in two', year: 1949, yearTo: 1962, lat: 37.956, lon: 126.678,
        text: [
          'On 1 October 1949 Mao Zedong stood above the gate at Tiananmen in Beijing and proclaimed the People\'s Republic of China. The losing side of the civil war moved to Taiwan. Both claimed to be the real China, and that argument still shapes the map.',
          'Korea had been a Japanese colony. In 1945 the Soviets and Americans split it along the 38th parallel, a line two American officers picked from a map late one night. In June 1950 the North invaded. The fighting swept down to the far south, up to the Chinese border, and back to the middle.',
          'It stopped in July 1953 close to where it had begun. Around a million soldiers and perhaps 1.5 to 3 million civilians were dead. There is a truce but no peace treaty. The strip between the two armies, 2.5 miles wide, has been empty for so long that it is full of rare cranes.',
          'In China, Mao\'s Great Leap Forward of 1958 set villages to making steel and faked the harvest figures. The famine that followed killed at least 15 million people. Some estimates go as high as 55 million.'
        ],
        pic: 'pics/coldwar-korea.webp',
        overlay: {
          type: 'lines', label: 'The moving front in Korea (simplified)', parts: [
            { name: 'June 1950: the 38th parallel', line: [[124.8, 38], [126.5, 38], [128.5, 38]], from: 1945, to: 1950, status: 'certain' },
            { name: 'September 1950: the far south', line: [[128.4, 35.1], [128.4, 36.0], [129.4, 36.2]], from: 1950, to: 1950, status: 'approx' },
            { name: 'November 1950: near China', line: [[125.2, 39.7], [126.5, 40.8], [127.5, 40.7], [129.7, 41.8]], from: 1950, to: 1950, status: 'approx' },
            { name: '1953: the truce line', line: [[126.68, 37.8], [127.0, 38.25], [127.8, 38.32], [128.36, 38.62]], from: 1953, to: 1995, status: 'certain' }
          ]
        },
        quiz: [
          Q('Where did the losing side of the Chinese civil war go?', 'Taiwan', 'Korea', 'Vietnam'),
          Q('Which line first split Korea?', 'The 38th parallel', 'The equator', 'The Yalu river'),
          Q('Did the Korean War end with a peace treaty?', 'No, only a truce', 'Yes, in 1953', 'Yes, in 1990')
        ],
        src: [W('Proclamation_of_the_People%27s_Republic_of_China'), W('Korean_War'), W('38th_parallel_north'), W('Division_of_Korea'), W('Korean_Demilitarized_Zone'), W('Great_Leap_Forward')]
      },
      {
        id: 'coldwar-vietnam', title: 'Vietnam, and the killing around it', year: 1954, yearTo: 1979, lat: 16.464, lon: 107.587,
        text: [
          'Vietnam had been French since the 1800s. In 1954 Ho Chi Minh\'s army dragged guns by hand over the mountains and beat the French at Dien Bien Phu. A conference in Geneva split the country at the 17th parallel until elections could be held. They never were.',
          'The United States feared that one country after another would turn communist, like falling dominoes. It backed the South, and from 1965 sent combat troops. Over half a million were there at the peak. Between about one and three million Vietnamese died, and 58,220 Americans. The North won in 1975, and Saigon became Ho Chi Minh City.',
          'In Cambodia the Khmer Rouge took power the same year. They emptied the cities and set out to kill anyone with an education or the wrong background. About two million people died in under four years, a quarter of the country.',
          'Less known in the West: in Indonesia in 1965-1966 the army and its helpers killed at least 500,000 people, real or supposed communists. Papers released later show that the American embassy knew and gave support. It was not spoken of in Indonesia for over thirty years.'
        ],
        pic: 'pics/coldwar-vietnam.webp',
        chart: {
          type: 'bar', title: 'Deaths, middle of the estimates', unit: 'thousand people',
          x: ['Vietnamese, 1955-75 (970-3,000)', 'Cambodia, 1975-79 (about 2,000)', 'Indonesia, 1965-66 (500-1,000)', 'Cambodians in the Vietnam war (275-310)', 'Americans in Vietnam (58)'], y: [1985, 2000, 750, 292, 58],
          src: [W('Vietnam_War'), W('Cambodian_genocide'), W('Indonesian_mass_killings_of_1965%E2%80%931966')]
        },
        overlay: {
          type: 'lines', label: 'Vietnam divided', parts: [
            { name: 'The 17th parallel, 1954-1975', line: [[106.6, 17.0], [107.1, 17.02]], from: 1954, to: 1975, status: 'certain' },
            { name: 'Ho Chi Minh trail (simplified)', line: [[105.7, 18.7], [105.9, 17.6], [106.5, 16.6], [107.0, 15.4], [107.2, 14.2], [107.0, 12.6], [106.5, 11.7]], from: 1959, to: 1975, status: 'approx' }
          ]
        },
        quiz: [
          Q('Where were the French beaten in 1954?', 'Dien Bien Phu', 'Saigon', 'Phnom Penh'),
          Q('What is Saigon called today?', 'Ho Chi Minh City', 'Hanoi', 'Hue'),
          Q('What share of Cambodia\'s people died under the Khmer Rouge?', 'About a quarter', 'About 1 percent', 'Three quarters')
        ],
        src: [W('Vietnam_War'), W('Battle_of_Dien_Bien_Phu'), W('Cambodian_genocide'), W('Indonesian_mass_killings_of_1965%E2%80%931966')]
      },
      {
        id: 'coldwar-africa', title: 'Seventeen new flags in one year', year: 1957, yearTo: 1975, lat: 5.556, lon: -0.197,
        text: [
          'At midnight on 6 March 1957 Kwame Nkrumah told a huge crowd in Accra that Ghana was free for ever. He named it after an old West African empire that had actually been hundreds of miles away. In 1960 alone seventeen African countries became independent. Slide from 1955 to 1965 and watch the colours change.',
          'Many of those who led it had fought for Britain and France in the world wars, or studied there, and took the talk of freedom at its word.',
          'In 1955 leaders from 29 Asian and African countries met at Bandung in Indonesia. They spoke for over half the world\'s people, without a European power in the room. Out of that grew the Non-Aligned Movement: countries that would not line up behind Washington or Moscow. Nehru of India, Nasser of Egypt, Nkrumah and Tito of Yugoslavia were its stars.',
          'The new states decided in 1964 to keep the colonial borders, odd as they were. Redrawing them looked more dangerous. In Nigeria, the attempt of Biafra to break away led to a war and famine. Estimates of the dead run from half a million to three million.'
        ],
        pic: 'pics/coldwar-nkrumah.webp',
        chart: {
          type: 'line', title: 'Members of the United Nations', unit: 'countries',
          x: ['1945', '1950', '1955', '1960', '1965', '1970', '1975', '1980', '1985', '1990', '1994'],
          y: [51, 60, 76, 99, 117, 127, 144, 154, 159, 159, 185],
          src: [W('Growth_in_United_Nations_membership'), W('Member_states_of_the_United_Nations')]
        },
        quiz: [
          Q('How many African countries became independent in 1960?', '17', '3', '54'),
          Q('Which leader led Ghana to independence?', 'Kwame Nkrumah', 'Nelson Mandela', 'Jomo Kenyatta'),
          Q('What was the Non-Aligned Movement?', 'Countries that joined neither bloc', 'A football league', 'A trade tax')
        ],
        src: [W('Kwame_Nkrumah'), W('Year_of_Africa'), W('Bandung_Conference'), W('Non-Aligned_Movement'), W('Decolonisation_of_Africa'), W('Nigerian_Civil_War')]
      },
      {
        id: 'coldwar-struggle', title: 'Freedom that had to be fought for', year: 1952, yearTo: 1994, lat: -26.268, lon: 27.859,
        text: [
          'Where many Europeans had settled, leaving was bloody. A million of them lived in Algeria, which France called part of itself. The war of 1954-1962 saw torture, bombs in cafes and villages emptied. French historians count 400,000 to 700,000 dead, Algerian ones 1.5 million. In Kenya Britain locked up huge numbers of people in camps to crush the Mau Mau revolt. In 2013 it expressed regret and paid more than 5,000 survivors.',
          'Congo got its freedom in June 1960 with hardly any Congolese officers or graduates, because Belgium had not trained them. Within months the prime minister, Patrice Lumumba, was overthrown. He was murdered in January 1961, with Belgian officers involved. The American CIA had plotted to kill him too. Mobutu then ruled for over thirty years.',
          'Portugal hung on the longest. Only after young officers overthrew the dictatorship in Lisbon in 1974, with carnations in their rifles, did Angola, Mozambique and Guinea-Bissau become free. In Angola, Cubans, South Africans, Americans and Soviets then fed a civil war that went on until 2002.',
          'South Africa\'s white government had its own system, apartheid, which decided by skin colour where you could live, work and love. After decades of protest, killings and boycotts Nelson Mandela walked out of prison in 1990, after 27 years. In 1994 everyone could vote, and he became president.'
        ],
        pic: 'pics/coldwar-mandela.webp',
        quiz: [
          Q('What happened in Lisbon in 1974 that freed Portugal\'s colonies?', 'A peaceful army revolt', 'An earthquake', 'A world cup'),
          Q('How long was Nelson Mandela in prison?', '27 years', '7 years', '2 years'),
          Q('Which country did France treat as part of France until 1962?', 'Algeria', 'Egypt', 'Ghana')
        ],
        src: [W('Algerian_War'), W('Mau_Mau_rebellion'), W('Congo_Crisis'), W('Patrice_Lumumba'), W('Carnation_Revolution'), W('Angolan_Civil_War'), W('Apartheid'), W('Nelson_Mandela')]
      },
      {
        id: 'coldwar-bomb', title: 'Thirteen days from the end', year: 1949, yearTo: 1987, lat: 23.117, lon: -82.388,
        text: [
          'For four years only the United States had the atomic bomb. In 1949 the Soviet Union tested one too. Then both built thousands, many of them far stronger than the one at Hiroshima, some of them hundreds of times. By 1986 they had over 63,000 between them.',
          'The idea was that nobody would start, because both would die. It nearly went wrong several times. In October 1962 an American spy plane found Soviet missiles in Cuba, 90 miles from Florida. For 13 days the world held its breath.',
          'Under the sea a Soviet submarine, rocked by American depth charges and cut off from Moscow, came close to firing a nuclear torpedo. Men who were on board later told it like this: three officers had to agree, and one, Vasily Arkhipov, said no. The Soviets took their missiles out of Cuba. In secret the Americans took theirs out of Turkey.',
          'The bombs did hurt people, in the places where they were tested: in the Marshall Islands, among Kazakhs near Semipalatinsk, in the Algerian desert, on Aboriginal land in Australia. Islanders from Bikini still cannot go home for good.'
        ],
        pic: 'pics/coldwar-bikini.webp',
        chart: {
          type: 'line', title: 'Nuclear warheads, United States and Soviet Union (later Russia) together', unit: 'warheads',
          x: ['1945', '1950', '1955', '1960', '1965', '1970', '1975', '1980', '1986', '1990', '2000', '2010', '2024'],
          y: [2, 304, 2622, 20265, 37283, 37744, 46754, 54769, 63476, 54372, 22765, 10281, 8088],
          src: 'https://ourworldindata.org/grapher/nuclear-warhead-stockpiles-lines.csv'
        },
        quiz: [
          Q('Where did the Soviet Union put missiles in 1962?', 'Cuba', 'Canada', 'Iceland'),
          Q('What did Vasily Arkhipov do?', 'He refused to fire a nuclear torpedo', 'He flew to the Moon', 'He built the Berlin Wall'),
          Q('What did the US secretly give up in return?', 'Its missiles in Turkey', 'Alaska', 'Florida')
        ],
        src: ['https://ourworldindata.org/grapher/nuclear-warhead-stockpiles-lines.csv', W('Cuban_Missile_Crisis'), W('Vasily_Arkhipov'), W('Nuclear_weapons_testing'), W('Bikini_Atoll')]
      },
      {
        id: 'coldwar-coups', title: 'The "cold" war was hot elsewhere', year: 1953, yearTo: 1989, lat: -33.438, lon: -70.65,
        text: [
          'The two giants never fought each other directly. They fought through other people\'s countries. In 1953 the American and British secret services helped overthrow Iran\'s elected prime minister, Mossadegh, who had taken over the oil industry. In 1954 the Americans did the same in Guatemala, where land reform touched a US fruit company. A long civil war followed. Up to 200,000 people died, most of them Maya.',
          'The Soviets sent tanks to Budapest in 1956 and to Prague in 1968, when their own allies tried to loosen things up.',
          'In Chile, on 11 September 1973, the army bombed the presidential palace. The elected socialist president, Salvador Allende, died there. General Pinochet\'s regime killed or "disappeared" about 3,000 people. It worked with other dictatorships, from Argentina to Brazil, to hunt opponents across borders.',
          'In 1979 Soviet troops entered Afghanistan. The United States, Pakistan and Saudi Arabia armed the resistance. The Soviets left after ten years, having lost some 15,000 soldiers. At least half a million Afghans were dead, probably many more, and the country was in ruins.'
        ],
        pic: 'pics/coldwar-la-moneda.webp',
        chart: {
          type: 'timeline', title: 'Governments pushed out or held down from outside', unit: 'year',
          x: ['Iran', 'Guatemala', 'Hungary', 'Czechoslovakia', 'Chile (with US pressure)', 'Afghanistan'], y: [1953, 1954, 1956, 1968, 1973, 1979],
          src: [W('1953_Iranian_coup_d%27%C3%A9tat'), W('1954_Guatemalan_coup_d%27%C3%A9tat'), W('Hungarian_Revolution_of_1956'), W('Prague_Spring'), W('1973_Chilean_coup_d%27%C3%A9tat'), W('Soviet%E2%80%93Afghan_War')]
        },
        quiz: [
          Q('What had Iran\'s Mossadegh taken over?', 'The oil industry', 'The army', 'The Suez Canal'),
          Q('Which city did Soviet tanks enter in 1968?', 'Prague', 'Paris', 'Vienna'),
          Q('What happened in Chile on 11 September 1973?', 'A military coup', 'An election', 'An earthquake')
        ],
        src: [W('1953_Iranian_coup_d%27%C3%A9tat'), W('1954_Guatemalan_coup_d%27%C3%A9tat'), W('Guatemalan_Civil_War'), W('1973_Chilean_coup_d%27%C3%A9tat'), W('Operation_Condor'), W('Soviet%E2%80%93Afghan_War'), W('Hungarian_Revolution_of_1956'), W('Prague_Spring')]
      },
      {
        id: 'coldwar-space', title: 'From a steppe in Kazakhstan to the Moon', year: 1957, yearTo: 1975, lat: 45.965, lon: 63.305,
        text: [
          'The rockets built to throw bombs could also throw things into orbit. On 4 October 1957 the Soviet Union launched Sputnik, a beeping metal ball about the size of a beach ball. Americans could hear it pass overhead on the radio, and were horrified.',
          'On 12 April 1961 Yuri Gagarin, a carpenter\'s son, circled the Earth in 108 minutes. The launch site was near Tyuratam in Kazakhstan. The Soviets called it Baikonur, after a place some 200 miles away. Two years later Valentina Tereshkova became the first woman in space.',
          'The Americans decided to go for the one thing nobody could have done yet. On 20 July 1969 Neil Armstrong stepped on the Moon. The rocket had left from the coast of Florida, close enough to the equator to get a push from the turning Earth.',
          'It cost a fortune and started with fear, but it gave everyone satellites, weather maps and, in the end, the position dot on your phone. In 1975 an American and a Soviet ship docked in orbit and the crews shook hands.'
        ],
        pic: 'pics/coldwar-moon.webp',
        chart: {
          type: 'timeline', title: 'The space race', unit: 'year',
          x: ['Sputnik', 'Gagarin', 'Tereshkova', 'First spacewalk', 'Moon landing', 'Handshake in orbit'], y: [1957, 1961, 1963, 1965, 1969, 1975],
          src: W('Space_Race')
        },
        quiz: [
          Q('In which country is Baikonur today?', 'Kazakhstan', 'Ukraine', 'Finland'),
          Q('Who was first in space?', 'Yuri Gagarin', 'Neil Armstrong', 'John Glenn'),
          Q('Why launch from near the equator?', 'The turning Earth gives a push', 'It is warmer', 'The Moon is closer')
        ],
        src: [W('Space_Race'), W('Sputnik_1'), W('Vostok_1'), W('Baikonur_Cosmodrome'), W('Apollo_11')]
      },
      {
        id: 'coldwar-1989', title: 'The year it all came down', year: 1980, yearTo: 1991, lat: 54.348, lon: 18.654,
        text: [
          'In August 1980 shipyard workers in Gdansk, Poland, went on strike and won the right to their own union, Solidarity. Within a year it had almost ten million members. The government banned it. It did not go away.',
          'In 1985 Mikhail Gorbachev took over in Moscow. The economy was stuck, the war in Afghanistan was going badly, and in April 1986 a reactor at Chernobyl blew up and the state first tried to hide it. Gorbachev allowed open debate, and let the countries of eastern Europe know that tanks would no longer come.',
          'In 1989 it went fast. Poland voted in June. Hungary cut its fence. On 23 August some two million people held hands in a chain 420 miles long across Estonia, Latvia and Lithuania. On 9 November an East German official muddled his notes at a press conference and said that the border was open, "immediately". Crowds went to the Wall, and the guards gave in.',
          'China went the other way. In June 1989 the army shot its way to Tiananmen Square in Beijing to end weeks of protest, killing hundreds at least, perhaps thousands.',
          'In December 1991 the leaders of Russia, Ukraine and Belarus met in a forest lodge and agreed that the Soviet Union was over. One country became fifteen, almost without a war, though not entirely.'
        ],
        pic: 'pics/coldwar-baltic-way.webp',
        chart: {
          type: 'timeline', title: 'From strike to the end of a superpower', unit: 'year',
          x: ['Solidarity founded', 'Gorbachev in charge', 'Chernobyl', 'Berlin Wall opens', 'Germany reunited', 'Soviet Union ends'], y: [1980, 1985, 1986, 1989, 1990, 1991],
          src: [W('Revolutions_of_1989'), W('Dissolution_of_the_Soviet_Union')]
        },
        overlay: {
          type: 'lines', label: 'The Baltic Way, 23 August 1989', parts: [
            { name: 'Two million people hand in hand', line: [[24.75, 59.44], [25.6, 58.36], [25.4, 57.54], [24.1, 56.95], [24.2, 56.4], [24.36, 55.73], [24.75, 55.25], [25.28, 54.69]], from: 1989, to: 1989, status: 'approx' }
          ]
        },
        quiz: [
          Q('In which city did Solidarity begin?', 'Gdansk', 'Moscow', 'Prague'),
          Q('What was the Baltic Way?', 'A human chain across three countries', 'A motorway', 'A ferry'),
          Q('How many countries did the Soviet Union split into?', '15', '5', '27')
        ],
        src: [W('Solidarity_(Polish_trade_union)'), W('Chernobyl_disaster'), W('Revolutions_of_1989'), W('Baltic_Way'), W('Fall_of_the_Berlin_Wall'), W('1989_Tiananmen_Square_protests_and_massacre'), W('Dissolution_of_the_Soviet_Union')]
      },
      {
        id: 'coldwar-yugoslavia', title: 'The end of Yugoslavia', year: 1991, yearTo: 1995, lat: 43.856, lon: 18.413,
        text: [
          'Yugoslavia was one country with six republics, several religions and one strong leader, Tito, who kept it out of both blocs. He died in 1980. In the hard years that followed, politicians, above all Slobodan Milosevic in Serbia, found that stirring up old fears won votes.',
          'Slovenia and Croatia left in June 1991. Slovenia got away after ten days of fighting. In Croatia, where many Serbs lived, the war was long. The town of Vukovar was shelled to rubble, and Dubrovnik\'s old walls came under fire.',
          'Bosnia and Herzegovina was the most mixed of all: Muslim Bosniaks, Orthodox Serbs, Catholic Croats, often in the same street. Bosnian Serb forces besieged Sarajevo for almost four years. All sides committed crimes, but most victims were Bosniaks. In July 1995, at Srebrenica, a place the United Nations had promised to protect, Bosnian Serb troops murdered over 8,000 men and boys. International courts have ruled that it was genocide. Some Serb politicians still reject that word.',
          'In Bosnia alone about 100,000 people died and over two million lost their homes. All the wars together killed some 130,000 to 140,000. The Dayton agreement stopped it in November 1995. After a further war, Kosovo declared itself independent in 2008. Many countries recognise it, and Serbia does not.'
        ],
        pic: 'pics/coldwar-sarajevo.webp',
        chart: {
          type: 'timeline', title: 'One country becomes seven', unit: 'year of independence',
          x: ['Slovenia', 'Croatia', 'Macedonia', 'Bosnia and Herzegovina', 'Montenegro and Serbia part', 'Kosovo (not recognised by all)'], y: [1991, 1991, 1991, 1992, 2006, 2008],
          src: W('Breakup_of_Yugoslavia')
        },
        quiz: [
          Q('Who held Yugoslavia together until 1980?', 'Tito', 'Stalin', 'Napoleon'),
          Q('Which city was besieged for almost four years?', 'Sarajevo', 'Zagreb', 'Ljubljana'),
          Q('What happened at Srebrenica in 1995?', 'Over 8,000 men and boys were murdered', 'A peace treaty was signed', 'A new capital was chosen')
        ],
        src: [W('Breakup_of_Yugoslavia'), W('Yugoslav_Wars'), W('Bosnian_War'), W('Siege_of_Sarajevo'), W('Srebrenica_massacre'), W('Kosovo')]
      },
      {
        id: 'coldwar-maps', title: 'How they pictured the world', year: 1945, yearTo: 1989, lat: 28.5, lon: -80.6,
        text: [
          'The blocs drew themselves. On American wall maps the Soviet Union was often red and, thanks to Mercator, monstrously large. Soviet maps for the public left things out. Whole "closed cities", where bombs and rockets were made, were missing or had a post-box number for a name.',
          'In 1973 the German historian Arno Peters presented a world map on which every country has its true size. Africa and South America hang down long and thin, and Europe shrinks. He called Mercator\'s map a colonial one. Mapmakers groaned: the shapes are badly stretched, and a Scottish clergyman, James Gall, had drawn the same map in the 1800s. But schools, churches and aid groups loved it, and it made millions of people ask a good question. Who decided how big we look?',
          'Then came pictures that no one had drawn. In December 1972 the crew of Apollo 17 photographed the whole Earth, lit by the Sun. In the original, the South Pole is at the top. NASA turned it round, because people expect north to be up. Even a photograph got corrected to match the map in our heads.',
          'The Blue Marble has no borders on it. Africa is in the middle.'
        ],
        pic: 'pics/coldwar-blue-marble.webp',
        quiz: [
          Q('What is true on the Gall-Peters map?', 'The sizes of countries', 'The shapes of countries', 'All distances'),
          Q('What was changed in the Blue Marble photo?', 'It was turned so north is up', 'Borders were added', 'The clouds were removed'),
          Q('What was missing from public Soviet maps?', 'Closed cities', 'The Volga', 'Moscow')
        ],
        src: [W('Gall%E2%80%93Peters_projection'), W('The_Blue_Marble'), W('Closed_city'), W('Cartographic_propaganda')]
      }
    ],
    places: [
      P('West Berlin', 'Berlin, Germany', 52.505, 13.3, 1949, 1990),
      P('East Berlin', 'Berlin, Germany', 52.517, 13.41, 1949, 1990),
      P('Bonn', 'Bonn, Germany', 50.735, 7.102, 1949, 1990),
      P('Budapest', 'Budapest, Hungary', 47.498, 19.041, 1945, 1995),
      P('Prague', 'Prague, Czechia', 50.087, 14.421, 1945, 1995),
      P('Gdansk', 'Gdansk, Poland', 54.348, 18.654, 1945, 1995),
      P('Leningrad', 'St Petersburg, Russia', 59.95, 30.317, 1945, 1991),
      P('Moscow', 'Moscow, Russia', 55.751, 37.617, 1945, 1995),
      P('Chernobyl', 'Pripyat, Ukraine', 51.389, 30.099, 1977, 1995),
      P('Vilnius', 'Vilnius, Lithuania', 54.687, 25.28, 1945, 1995),
      P('Viskuli', 'Belovezha Forest, Belarus', 52.617, 23.95, 1991, 1991),
      P('Baikonur', 'Baikonur, Kazakhstan', 45.965, 63.305, 1955, 1995),
      P('Semipalatinsk', 'Semey area, Kazakhstan', 50.028, 78.996, 1949, 1989),
      P('Lahore', 'Lahore, Pakistan', 31.55, 74.344, 1947, 1995),
      P('Delhi', 'Delhi, India', 28.667, 77.217, 1947, 1995),
      P('Dacca', 'Dhaka, Bangladesh', 23.729, 90.394, 1947, 1982),
      P('Jerusalem', 'Jerusalem', 31.777, 35.234, 1945, 1995, 'certain', 'Claimed as a capital by both Israelis and Palestinians.'),
      P('Cairo', 'Cairo, Egypt', 30.044, 31.236, 1945, 1995),
      P('Suez Canal', 'Egypt', 30.7, 32.34, 1945, 1995),
      P('Tehran', 'Tehran, Iran', 35.689, 51.389, 1945, 1995),
      P('Kabul', 'Kabul, Afghanistan', 34.533, 69.166, 1945, 1995),
      P('Peking', 'Beijing, China', 39.904, 116.408, 1949, 1995),
      P('Taipei', 'Taipei, Taiwan', 25.04, 121.56, 1949, 1995),
      P('Panmunjom', 'border of North and South Korea', 37.956, 126.678, 1951, 1995),
      P('Seoul', 'Seoul, South Korea', 37.56, 126.99, 1945, 1995),
      P('Pyongyang', 'Pyongyang, North Korea', 39.017, 125.748, 1945, 1995),
      P('Dien Bien Phu', 'Dien Bien Phu, Vietnam', 21.402, 103.031, 1954, 1954),
      P('Hanoi', 'Hanoi, Vietnam', 21.024, 105.841, 1945, 1995),
      P('Saigon', 'Ho Chi Minh City, Vietnam', 10.776, 106.702, 1945, 1976),
      P('Phnom Penh', 'Phnom Penh, Cambodia', 11.57, 104.921, 1945, 1995),
      P('Bandung', 'Bandung, Indonesia', -6.922, 107.607, 1955, 1955),
      P('Algiers', 'Algiers, Algeria', 36.776, 3.059, 1945, 1995),
      P('Accra', 'Accra, Ghana', 5.556, -0.197, 1945, 1995),
      P('Lagos', 'Lagos, Nigeria', 6.456, 3.394, 1945, 1995),
      P('Leopoldville', 'Kinshasa, DR Congo', -4.322, 15.312, 1945, 1966),
      P('Elisabethville', 'Lubumbashi, DR Congo', -11.66, 27.48, 1945, 1966),
      P('Nairobi', 'Nairobi, Kenya', -1.286, 36.817, 1945, 1995),
      P('Luanda', 'Luanda, Angola', -8.815, 13.23, 1945, 1995),
      P('Lourenco Marques', 'Maputo, Mozambique', -25.97, 32.58, 1945, 1976),
      P('Salisbury', 'Harare, Zimbabwe', -17.829, 31.052, 1945, 1982),
      P('Soweto', 'Johannesburg, South Africa', -26.268, 27.859, 1963, 1995),
      P('Robben Island', 'Cape Town, South Africa', -33.807, 18.371, 1961, 1991),
      P('Havana', 'Havana, Cuba', 23.137, -82.359, 1959, 1995),
      P('Bay of Pigs', 'Cuba', 22.217, -81.167, 1961, 1961),
      P('Guatemala City', 'Guatemala City, Guatemala', 14.62, -90.53, 1954, 1995),
      P('Managua', 'Managua, Nicaragua', 12.155, -86.274, 1979, 1990),
      P('Santiago', 'Santiago, Chile', -33.438, -70.65, 1970, 1995),
      P('Cape Canaveral', 'Florida, USA', 28.47, -80.54, 1950, 1995),
      P('Washington', 'Washington, D.C., USA', 38.9, -77.04, 1945, 1995),
      P('Bikini', 'Bikini Atoll, Marshall Islands', 11.6, 165.38, 1946, 1958),
      P('Reykjavik', 'Reykjavik, Iceland', 64.147, -21.935, 1986, 1986),
      P('Belgrade', 'Belgrade, Serbia', 44.818, 20.457, 1945, 1995),
      P('Vukovar', 'Vukovar, Croatia', 45.35, 19.003, 1991, 1991),
      P('Sarajevo', 'Sarajevo, Bosnia and Herzegovina', 43.856, 18.413, 1992, 1995),
      P('Srebrenica', 'Srebrenica, Bosnia and Herzegovina', 44.1, 19.3, 1993, 1995)
    ]
  });
})();
