#Starts from Node 22 and names this stage as build
FROM node:22-alpine AS build

#sets /app as the working directory. 
WORKDIR /app

#copies package files and installs dependencies. Copies only package.json, package-lock.json and .npmrc to leverage Docker cache.
#copies the rest of the application code and builds it.
COPY package*.json .npmrc ./
#installs exactly what the lockfile specifies
RUN npm ci

#copies the rest of the application code and builds it. using ignore file to filter what is copied
COPY . .
#builds the application
RUN npm run build


#Starts a fresh image, nothing from previous stage is carried over
FROM node:22-alpine AS runtime

#same directory
WORKDIR /app

#NODE_ENV = production enables production behaviour.
#PORT sets the port the application will listen on.
ENV NODE_ENV=production \
    PORT=3002

#copies package files and installs only production dependencies
COPY package*.json .npmrc ./
#Installs only runtime dependencies then deletes the npm cache to reduce image size
RUN npm ci --omit=dev && npm cache clean --force

#takes the compiled bundle from the build stage and copies it to the runtime image
#chown ensures the copied files are owned by the unprivileged node user
COPY --from=build --chown=node:node /app/dist ./dist
#Copies static assets such as CSS, images, and other public files
COPY --chown=node:node public ./public
#Copies the njk files, which are read at runtime 
COPY --chown=node:node views ./views

#Documents that the container listens on the specified port
EXPOSE 3002

#Drops privileges to the unprivileged node user
USER node

#The default start command, which runs dist/index.js per package.json.                                               
CMD ["npm", "start"]