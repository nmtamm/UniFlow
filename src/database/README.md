# Database Set Up Guidelines:
## Drop existed database (if any)
If you run with SSMS in Windows, get to the database name (e.g., UniFlowDB), right click and select **Delete**, choose **Close existing connections** then click **OK** to finish
![alt text](img/drop_database.png)

## Create new database 
Run [schema.sql](/src/backend/app/database/schema.sql)

## Create trigger 
Run [trigger.sql](/src/backend/app/database/trigger.sql)

## Seed user data 
Run [mock_data.sql](/src/backend/app/database/mock_data.sql). **DO NOT RUN EVERYTHING IN THIS SCRIPT**

![alt text](img/seed_user_data.png)

## Add new project
Get to `http://localhost:5173`, log in to any account, click **Add Project** and add your Telegram/Discord

## Seed purpose and sprint data
Run [mock_data.sql](/src/backend/app/database/mock_data.sql). **RUN THE LAST TWO BLOCK IN THIS SCRIPT** 

![alt text](img/seed_purpose_sprint.png)
