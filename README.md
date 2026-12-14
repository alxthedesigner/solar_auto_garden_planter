# Automated Solar Powered Planter

This is a low-powered, offline-first setup that uses a gravity and automation to move rainwater and runs without an external water line, without a water pump, without any electricity line from the house, and without home wifi (though this solution does have is wifi capabilities). 


This planter is a piece of self-reliant infrastructure that you control, and the Commune app lets you monitor your plants, set their watering conditions, and learn so much more about your garden (and basic survival skills) along the way. Here are the project's goals:



*(Insert Goals image here)[]*



Even though this can be used as a stand-alone, offline planter, you can also control it from your computer (on your home wifi) or on your phone (on the planter's wifi).

Two separate projects live here but each works without the other.

```
solar_powered_auto_planter/
  commune_app/                the app you use: Planter, Garden ID and Database tabs
  automated_planter_system/   the planter: firmware, watering logic, Raspberry Pi bridge, build guide, drawings, parts list
```


# Commune App Functionality
**Commune App** (`commune_app/`)
The software that holds the data: the planter's readings, what the garden identifier identifies, and the database you put on portable drives.

### **Planter:**
  - **Watering Schedule:** Monitor and set each zone's moisture, watering, and the types of plants and pests present
  - **Compare & Impact:** Track both automated and manual planters to compare them
  - **Logs:** keep logs and receive reports on your planters by download or by email.
### **Garden ID:** 
Identify the plants, pests and animals in your garden on the spot. Then, added what you've identified to Planter section planter zone to keep track of what is in your garden.
  - **Needs Identification:** Show you the things you've uncovered in your garden that need further research to identify
  - **Identified:** The plants or pests you've identified, and potentially remedied, in your garden.
### **Database:** 
Set of offline websites users can put onto a portable, external hard drive. Put resources into the queue, save them as packages, and download them to carry to your other devices.


# Automated Planter Functionality
**Automated Planter System** (`automated_planter_system/`)
Keeps watering plants without the Commune app and without the internet. By default it is designed to work completely offline after setting up the SD Card. Alternatively, users have the option to connect to the planter with their phones via wifi or with their laptop via a raspberry pi.

### **5 Main Systems that make up the planter:**
  - **Control System:** where the planter receives its power, what reads in the sensors, and where the user sets the planter's automatic settings. This system includes the solar battery, wire box, and control board (perf board) components.
  - **Gutter System:** attached to the house to direct the rainwater into the water collection drum.
  - **Water System:** the route from the water collection drum through the hoses and attachments that guide the water to the planter. This includes the water drum and the water outlet.
  - **Planter System:** this is where the sensors to monitor planter conditions and the emitters to control water flow are located. The planter is separated into zones and this is where the data for the comparisons and logs are generated.
  - **Home System:** This is where you flash the SD Card with the firmware to set up your offline planter and where you can download parts of your database. This is also where you enable the (optional) connection to the planter via wifi through the computer or phone. 


### **How the System Connects:**


*(Insert planter connections diagram here)[]*



## License

[Apache License 2.0](LICENSE): free for anyone to use, change and share, including commercially, with a patent grant from every contributor.
