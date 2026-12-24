# --- Stage 1: Build ---
FROM node:20-alpine AS builder

WORKDIR /app

# Instala dependências
COPY package*.json ./
RUN npm install

# Copia código fonte
COPY . .

# Build da aplicação Vite
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
ARG VITE_GUEST_CHECKOUT_ENABLED=true
ENV VITE_GUEST_CHECKOUT_ENABLED=$VITE_GUEST_CHECKOUT_ENABLED
ARG VITE_PAYMENTS_UI_ENABLED=false
ENV VITE_PAYMENTS_UI_ENABLED=$VITE_PAYMENTS_UI_ENABLED
ARG VITE_GOOGLE_CLIENT_ID=
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
ARG VITE_MAPBOX_ACCESS_TOKEN=
ENV VITE_MAPBOX_ACCESS_TOKEN=$VITE_MAPBOX_ACCESS_TOKEN
ARG VITE_VAPID_PUBLIC_KEY=
ENV VITE_VAPID_PUBLIC_KEY=$VITE_VAPID_PUBLIC_KEY

RUN npm run build

# --- Stage 2: Production ---
FROM nginx:alpine AS runner

# Copia configuração personalizada do Nginx (deve estar dentro do build context)
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copia assets estáticos do builder
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
