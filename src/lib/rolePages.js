// Published job facts copied from https://berkeleyomnium.com/volunteer/roles on 2026-12-08.
// Summaries and duty lines are that page's text. It has no sag or HAM radio job.
// `driving` marks race-caravan jobs, whose page lists the USA Cycling driver license, MVR and insurance.

export const roleGroups = [
  {
    "name": "Both races",
    "ids": [
      "course-setup",
      "course-marshal",
      "registration",
      "results",
      "prize-support",
      "volunteer-food",
      "food-vendors",
      "photographer",
      "videographer",
      "course-teardown",
      "course-cleanup",
      "race-sweep",
      "course-prep",
      "loading",
      "flyering",
      "marketing",
      "sponsor-outreach",
      "race-planning",
      "extra-hands",
      "truck-unload"
    ]
  },
  {
    "name": "BHRR",
    "ids": [
      "bhrr-parking",
      "feed-zone",
      "follow-car",
      "full-race-follow-car"
    ]
  },
  {
    "name": "BSC",
    "ids": [
      "announcer",
      "kids-race",
      "kids-clinic"
    ]
  }
];

export const rolePages = {
  "course-setup": {
    "name": "Course setup",
    "summary": "Put the course in place before the first field rolls out: cones, signs, course equipment and the areas racers check in at.",
    "whyVolunteer": "Work with the early crew and see the course take shape before racing starts. The next time you pass those corners, you’ll know you helped get them race-ready.",
    "when": "Race morning",
    "days": "Saturday: road race, Sunday: criterium",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "At the road race, set out signs and cones at the junctions and park entrances around the 18.76-mile Three Bears loop. The 2024 set-up plan used Caution Bike Race and Flagman Ahead signs, barricades and a lot of cones.",
      "At the criterium, help get the four-corner course beside Ohlone Park ready, from the start/finish on Hearst Avenue to the corners.",
      "Put up the registration and results areas: tables, canopies and whatever else needs carrying."
    ]
  },
  "course-marshal": {
    "name": "Course marshal",
    "summary": "Stand at an assigned spot where the course meets everyone else, watch for the race and help keep people out of its way.",
    "whyVolunteer": "You’ll get to know one corner of the race and see how the riders take it lap after lap. Your calls help keep the course clear for the next group.",
    "when": "During racing",
    "days": "Saturday: road race, Sunday: criterium",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Go to your assigned spot: a junction, a driveway, a park entrance or a pedestrian crossing.",
      "Watch for the race and let drivers, people walking and spectators nearby know it's coming.",
      "Keep spectators off the road at the road race and behind the barriers at the criterium.",
      "At the criterium, help people cross the course only at the marked crossings, when it's clear.",
      "Report anything that could put riders at risk, like debris or a car on course, the way your instructions tell you to."
    ]
  },
  "registration": {
    "name": "Registration",
    "summary": "Check racers in, get them their numbers and point them to wherever they need to be next.",
    "whyVolunteer": "Meet riders as they come in, from first-timers with questions to racers who already know the drill. A warm welcome and a clear answer can settle someone’s nerves before the start.",
    "when": "Race morning, During racing",
    "days": "Saturday: road race, Sunday: criterium",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Check racers in at the registration table.",
      "Hand racers their numbers.",
      "Help racers entering on the day get through the paperwork.",
      "Answer the questions every racer asks: where's staging, where are the toilets, when does my field go.",
      "Keep the line moving when every field shows up at once."
    ]
  },
  "results": {
    "name": "Results and timing",
    "summary": "Help the results team keep track of every racer and get results out, working alongside the race officials.",
    "whyVolunteer": "If you like working out who finished where, you’ll get to see how race results come together. Your careful checks help riders get the right result for the effort they put in.",
    "when": "During racing, After racing",
    "days": "Saturday: road race, Sunday: criterium, After racing",
    "experience": "Experience needed",
    "firstTime": "Better with experience",
    "duties": [
      "Help enter and check racer information in the results system.",
      "Support timing and results while races are running.",
      "Send racers with results questions to the right person."
    ]
  },
  "prize-support": {
    "name": "Prizes and podiums",
    "summary": "Sort the prizes, keep track of which places get what and help get them to the right racers.",
    "whyVolunteer": "You’ll help turn the finish into a celebration. It’s a good job if you like keeping track of details and seeing the riders get their moment on the podium.",
    "when": "During racing, After racing",
    "days": "Saturday: road race, Sunday: criterium, After racing",
    "experience": "Helps to understand racing",
    "firstTime": "Yes",
    "duties": [
      "Sort sponsor prizes by race and place before the podiums start.",
      "Keep the list of which prizes go to which places in which fields.",
      "Help podiums run on time by having the right racers and prizes ready."
    ]
  },
  "volunteer-food": {
    "name": "Volunteer food",
    "summary": "Plan the food and water for the volunteer crews, then get it to them on race day.",
    "whyVolunteer": "A bottle of water or a bite to eat goes a long way for a marshal who can’t leave their corner. You’ll meet the crews working different parts of the race as you bring supplies around.",
    "when": "Before race weekend, Race morning, During racing",
    "days": "Before race weekend, Saturday: road race, Sunday: criterium",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Help work out how much food and water the volunteer crews need, and when.",
      "Pick up the food and set it out for volunteers.",
      "Take food and water to volunteers who can't leave their spots, like marshals and the feed zone crew."
    ]
  },
  "food-vendors": {
    "name": "Food vendor coordination",
    "summary": "Line up the food trucks and vendors that feed racers and spectators, and help them get set up on race day.",
    "whyVolunteer": "Work with local vendors and help make the venue a place where people want to stick around between races. If you enjoy being the point person when plans change, this job gives you plenty to do.",
    "when": "Weeks before, Race morning",
    "days": "Before race weekend, Saturday: road race, Sunday: criterium",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Find and confirm food trucks or vendors for each race.",
      "Send vendors what they need to know ahead of time: when to arrive, where to set up and when racing runs.",
      "Meet vendors on race morning and show them their spot.",
      "Be the person a vendor calls if something comes up."
    ]
  },
  "photographer": {
    "name": "Photographer",
    "summary": "Photograph race weekend: the racing, and the people and work that make it happen.",
    "whyVolunteer": "Look for the moments people miss while watching the finish, like a volunteer getting a corner ready or teammates cheering from the curb. Your photos give the people doing the work something to share.",
    "when": "Race morning, During racing, After racing",
    "days": "Saturday: road race, Sunday: criterium, After racing",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Shoot the racing, from the climbs at the road race to the corners at the criterium.",
      "Get the pictures nobody else takes: a first-time racer pinning on a number, a junior warming up, a marshal at an intersection, kids at the skills clinic, volunteers loading the truck, teams hanging around after racing.",
      "Cover the podiums, sponsors and the crowd."
    ]
  },
  "videographer": {
    "name": "Videographer",
    "summary": "Film race weekend for short videos and reels: the racing, and the people and work around it.",
    "whyVolunteer": "Catch how race day sounds and moves, from the announcer’s call to a crew packing up after the finish. The clips give volunteers and riders a way to relive parts of the day they missed.",
    "when": "Race morning, During racing, After racing",
    "days": "Saturday: road race, Sunday: criterium, After racing",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Film the racing: attacks on the climbs at the road race, corners and sprints at the criterium.",
      "Get the clips that tell the rest of the story: registration on race morning, a marshal's view, the kids race, the truck getting loaded.",
      "Grab short reactions from racers and volunteers who are happy to talk.",
      "Share your footage for race recaps and social posts."
    ]
  },
  "course-teardown": {
    "name": "Course teardown",
    "summary": "Take the course back down after the last race and get everything back in the truck.",
    "whyVolunteer": "Work with the crew that takes down the course and watch the venue turn back into its everyday self. With a few people working together, you can see the pile of gear shrink quickly.",
    "when": "After racing",
    "days": "Saturday: road race, Sunday: criterium, After racing",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Collect the signs and cones from around the course.",
      "Take down the start/finish, registration and results areas, from tables to canopies.",
      "At the criterium, help clear the course so the streets can reopen.",
      "Load everything back into the truck."
    ]
  },
  "course-cleanup": {
    "name": "Course cleanup",
    "summary": "Pick up what a race leaves behind so the course and venue look the way we found them.",
    "whyVolunteer": "Leave the roads and park ready for the neighbors who use them after the race. If you enjoy a hands-on shift with a clear finish, you’ll see exactly what you got done.",
    "when": "After racing",
    "days": "Saturday: road race, Sunday: criterium, After racing",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Walk the course and venue picking up trash, dropped bottles, gel wrappers, zip ties and tape.",
      "Check the registration, finish and feed areas once they're packed up.",
      "Get it all bagged and into the right bins."
    ]
  },
  "race-sweep": {
    "name": "Race sweep",
    "summary": "Come through behind the last riders so the race knows the course behind them is clear.",
    "whyVolunteer": "You help the race take care of the last rider as well as the first by reporting stops and telling organizers when the course is clear. This is a good fit if you like a steady assignment where paying attention matters.",
    "when": "During racing",
    "days": "Saturday: road race, Sunday: criterium",
    "experience": "Experience needed",
    "firstTime": "Better with experience",
    "duties": [
      "Follow behind the last riders on course.",
      "Note riders who have stopped and pass that on the way you're instructed to.",
      "Let the race know when the course behind you is clear."
    ]
  },
  "course-prep": {
    "name": "Course prep days",
    "summary": "Help on the course prep days in the lead-up to race weekend, getting the courses ready before anyone races them.",
    "whyVolunteer": "Spend time outdoors with the crew and see the course before the rush of race weekend. You’ll learn what the organizers look for when they get a road or corner ready for racing.",
    "when": "Weeks before",
    "days": "Before race weekend",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Join a prep day before race weekend.",
      "Work on whatever the courses need that year, alongside the organizers who plan them."
    ]
  },
  "loading": {
    "name": "Loading the truck",
    "summary": "Before race weekend, everything the races need goes into the truck. You help put it there.",
    "whyVolunteer": "See what it takes to fit a race into a truck. If you like a good packing puzzle and a crew that can tell when the job is done, this is a satisfying way to help before race weekend.",
    "when": "Before race weekend",
    "days": "Before race weekend",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Carry and load course equipment: cones, signs and barricades.",
      "Load the tables, canopies and supplies that registration and results run on.",
      "Pack it so the setup crews can find things on race morning."
    ]
  },
  "flyering": {
    "name": "Flyers and posters",
    "summary": "Get the word out in the weeks before race weekend, in places where cyclists and Berkeley neighbors will see it.",
    "whyVolunteer": "Give a Berkeley neighbor a reason to come watch a bike race. If you like talking about cycling and visiting local shops, you can help spread the word before race weekend.",
    "when": "Weeks before",
    "days": "Before race weekend",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Drop flyers or posters at bike shops, cafés and other local businesses that say yes.",
      "Bring flyers to club rides and cycling events.",
      "Post on community boards that are meant for it."
    ]
  },
  "marketing": {
    "name": "Marketing and club outreach",
    "summary": "Help racers, volunteers, sponsors and neighbors hear about the Berkeley Omnium in the weeks and months before it happens.",
    "whyVolunteer": "If you like telling stories, help people picture what the Omnium looks like from the curb, on the course, or behind the registration table. A clear post can help a first-time spectator know where to show up.",
    "when": "Weeks before",
    "days": "Before race weekend",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Write, design or schedule social posts and race-week updates.",
      "Reach out to cycling clubs and teams about racing and volunteering.",
      "Promote the race's sponsors in posts and race-week updates.",
      "Make content: short videos, photos, race previews."
    ]
  },
  "sponsor-outreach": {
    "name": "Sponsor outreach",
    "summary": "Help find and look after the businesses that back the races, from Berkeley shops to cycling brands.",
    "whyVolunteer": "Get to know the local businesses and cycling brands that help put on the race. It’s satisfying to see a conversation turn into something riders or volunteers can use on race day.",
    "when": "Weeks before",
    "days": "Before race weekend",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Introduce the Berkeley Omnium to businesses you know, from Berkeley shops and cafés to cycling brands.",
      "Help follow up on sponsorship conversations with the organizing committee.",
      "Line up product for prizes, the feed zone or the kids race.",
      "Help make sure sponsors get what was agreed on race weekend."
    ]
  },
  "race-planning": {
    "name": "Race planning and projects",
    "summary": "Take on a piece of the race to plan or improve, at any time of year.",
    "whyVolunteer": "Pick a piece of race weekend you’d like to make easier, such as check-in or volunteer scheduling. You’ll get to work through the idea with the crew and see how it works on race day.",
    "when": "Weeks before",
    "days": "Before race weekend",
    "experience": "Helps to understand racing",
    "firstTime": "Better with experience",
    "duties": [
      "Work out what needs to happen for part of race weekend, and when.",
      "Improve a process, like volunteer scheduling, check-in or race-morning communication.",
      "Coordinate a project with the organizing committee and other volunteers.",
      "Spot what went wrong last time and help turn ideas into changes on race weekend."
    ]
  },
  "extra-hands": {
    "name": "Extra hands",
    "summary": "Tell us when you're free and help wherever race weekend needs someone.",
    "whyVolunteer": "If you like variety, this is a chance to see a few jobs in one shift. You might help a table through a rush or bring supplies to a crew that needs them right away.",
    "when": "Race morning, During racing, After racing",
    "days": "Saturday: road race, Sunday: criterium, After racing",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Fill gaps on the day: another marshal, another pair of hands at registration, a supply run.",
      "Find the missing table. Find the zip ties."
    ]
  },
  "truck-unload": {
    "name": "Unloading the truck",
    "summary": "The day after the criterium, unload the race equipment and put it away so it's ready for next year.",
    "whyVolunteer": "You’ll finish the weekend with a small crew and leave next year’s organizers a truckload less to sort out. There’s a clear stopping point when the last piece of gear is back where it belongs.",
    "when": "The day after",
    "days": "The day after",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Unload the equipment from the truck.",
      "Put it back in storage, organized so it's easy to find next time.",
      "Check items back in and note anything damaged or missing."
    ]
  },
  "bhrr-parking": {
    "name": "Parking",
    "summary": "Help racers arriving at Orinda BART park and find registration and staging.",
    "whyVolunteer": "You’re one of the first people riders meet when they arrive in Orinda. If you like giving quick directions and putting people at ease, you can help them get from the car to the start with less stress.",
    "when": "Race morning",
    "days": "Saturday: road race",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Point arriving racers toward the parking areas at Orinda BART.",
      "Help keep the registration and staging area clear of parked cars.",
      "Answer the first questions of the morning: where's registration, where are the toilets, where do we stage."
    ]
  },
  "feed-zone": {
    "name": "Feed zone",
    "summary": "Hand up neutral bottles to racers and help keep the road race feed zone organized and safe.",
    "whyVolunteer": "You’ll work alongside a crew timing bottle handups as riders come through. It’s a busy roadside job where getting the handoff right makes a difference to a rider who needs a drink.",
    "when": "During racing",
    "days": "Saturday: road race",
    "experience": "Helps to understand racing",
    "firstTime": "Better with experience",
    "duties": [
      "Hand up neutral bottles to racers who want one, while supplies last.",
      "Help keep feeders organized. Teammates, friends and family can hand bottles to their own racers here.",
      "Keep spectators who aren't feeding out of the way.",
      "Collect dropped and tossed bottles once a group has gone through."
    ]
  },
  "follow-car": {
    "name": "Follow car driver",
    "summary": "Drive in the race caravan behind a group of racers on the Three Bears loop.",
    "whyVolunteer": "A follow car gives the officials a vehicle in the caravan as racing moves around the Three Bears loop. If you enjoy a precise driving assignment, this is a chance to learn how the caravan works while keeping your attention on the road.",
    "when": "During racing",
    "days": "Saturday: road race",
    "experience": "Experience needed",
    "driving": true,
    "firstTime": "Better with experience",
    "duties": [
      "Drive your assigned position in the caravan behind a group of racers.",
      "Follow the race officials' and organizers' instructions for the whole drive.",
      "Keep your full attention on the road, the riders and those instructions."
    ]
  },
  "full-race-follow-car": {
    "name": "Full-race follow car",
    "summary": "A follow-car assignment that stays in the caravan for the full race distance.",
    "whyVolunteer": "Stay with the race from start to finish and see how the caravan changes over the full distance. It suits drivers who enjoy staying focused on a defined job for several hours.",
    "when": "During racing",
    "days": "Saturday: road race",
    "experience": "Experience needed",
    "driving": true,
    "firstTime": "Better with experience",
    "duties": [
      "Stay behind your assigned field for the full race. SAG drivers pick up stranded riders.",
      "Stay focused through a long drive with riders around the car."
    ]
  },
  "announcer": {
    "name": "Announcer",
    "summary": "Call the criterium on the mic: who's off the front, the primes, the chase and the final sprint.",
    "whyVolunteer": "Help the people behind the barriers follow the race as it changes from lap to lap. If you enjoy calling what you see and getting a crowd to cheer for a chase, the mic is a good fit.",
    "when": "During racing",
    "days": "Sunday: criterium",
    "experience": "Helps to understand racing",
    "firstTime": "Better with experience",
    "duties": [
      "Call the racing for spectators: breakaways, chases, primes and the sprint.",
      "Announce primes and thank the sponsors putting them up.",
      "Tell the crowd what's racing now and what's up next.",
      "Help with announcements around the kids race."
    ]
  },
  "kids-race": {
    "name": "Kids race helper",
    "summary": "Help kids line up, ride and finish their own race on the Berkeley Streets course, and cheer like it's the final sprint.",
    "whyVolunteer": "Help kids have their own moment on the Berkeley Streets course. You can cheer them through the finish and make the day feel like a race for riders of every speed.",
    "when": "During racing",
    "days": "Sunday: criterium",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Help families find kids race check-in at registration.",
      "Help get kids lined up at the start.",
      "Stand along the course while they ride.",
      "Cheer. Loudly."
    ]
  },
  "kids-clinic": {
    "name": "Kids skills clinic helper",
    "summary": "Help the clinic leaders run a free skills session for young riders, from setting up to cheering them on.",
    "whyVolunteer": "Help a young rider practice a skill and cheer when it starts to click. You’ll work with the clinic leaders to make it easier for kids to try something new on a bike.",
    "when": "During racing",
    "days": "Sunday: criterium",
    "experience": "No cycling experience needed",
    "firstTime": "Yes",
    "duties": [
      "Help set up the clinic area before it starts.",
      "Point families to the clinic and help kids get ready to ride.",
      "Make sure every rider has a helmet on.",
      "Help the clinic leaders keep things moving, and encourage the kids.",
      "Pack up afterward."
    ]
  }
};
