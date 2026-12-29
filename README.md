<img align="right" width="126" height="112" src="./docs/pixel-dorm.gif" alt="Общежитие вечером">

# Student Management

Мы с [Андреем Сырчиным](https://github.com/l1234-tech) сделали приложение для учёта студентов в общежитии. В семи лабораторных можно проследить, как менялся проект от первой формы заселения до синхронизации открытых вкладок и поиска по объявлениям Telegram.

[Запустить ЛР №7](7%20lab/README.md#запуск) · [Сводный отчёт](7%20lab/REPORT.md) · [Лекции](lectures/README.md)

<br clear="right">

## Карта проекта

Каждый каталог содержит свою версию приложения. Ссылки ведут на отчёты с архитектурой, инструкциями запуска и сценариями проверки.

| № | Отчёт | Главное изменение | Адрес по умолчанию |
| --- | --- | --- | --- |
| 1 | [Интерфейс](1-2%20lab/README.md#работа-1) | Таблица, карточка и форма с клиентской проверкой | Общий проект с №2 |
| 2 | [Сервер Django](1-2%20lab/README.md#работа-2) | REST API и хранение записей в JSON | [8000](http://localhost:8000/) |
| 3 | [Java и PostgreSQL](3%20lab/README.md) | Роли, JWT, транзакции и постраничная выдача | [8080](http://localhost:8080/) |
| 4 | [Приложение на Vue](4%20lab/README.md) | Отдельный клиент, Pinia, поиск и Docker Compose | [8084](http://localhost:8084/) |
| 5 | [Серверный рендеринг Nuxt](5%20lab/README.md) | SSR, серверный API и сессия в HttpOnly-cookie | [3000](http://localhost:3000/) |
| 6 | [Аудит и события](6%20lab/README.md) | Журнал изменений, CSV и обновления открытых страниц | [8086](http://localhost:8086/) |
| 7 | [RAG по Telegram](7%20lab/README.md) | Фоновая индексация, семантический поиск и ответы с цитатами | [8086/rag](http://localhost:8086/rag) |

## Какую версию запустить

- **Для знакомства с CRUD** подойдёт №4. Docker Compose собирает Vue, Java из №3 и отдельную PostgreSQL.
- **Для разработки интерфейса** запустите №3 и клиент №4 или №5. Оба клиента используют один контракт Java API.
- **Для демонстрации RAG** запускайте только №7. В каталоге уже есть собственные Java, Nuxt и Node.js. Для загрузки истории нужна пользовательская сессия Telegram.

> ЛР №6 и №7 занимают одни и те же порты хоста — 8086 и 5433. Перед переключением выполните `docker compose down` в каталоге работающей версии. Именованные тома с данными сохранятся.

## Архитектура итоговой версии

```mermaid
flowchart LR
  Browser[Браузер] --> Gateway[Nginx]
  Gateway -->|Страницы и API студентов| Nuxt[Nuxt]
  Nuxt --> Java[Spring Boot]
  Java --> DB[(PostgreSQL)]
  Gateway <-->|CSV, RAG, WebSocket| Node[Node.js]
  Node -->|Проверка сессии и операции со студентами| Java
  Node --> Queue[BullMQ / Redis]
  Queue --> Worker[Обработчик индексации]
  Worker -->|История| TG[Telegram]
  Worker -->|Эмбеддинги| Models[Ollama]
  Worker -->|Запись| Vector[(Qdrant)]
  Node -->|Поиск| Vector
  Node -->|Вопрос и фрагменты| Models
```

Java управляет учётными записями, студентами и аудитом. Node.js проверяет сессию через Java и ведёт отдельный индекс сообщений. Данные студентов не нужны для поиска по чату.

## Материалы

- [Развитие проекта в №1–2](docs/labs-1-2.md) и [архив первого README](docs/source-readme.md).
- [Вопросы к защите №3](3%20lab/DEFENSE.md), [коллекция Postman](3%20lab/postman/Lab3.postman_collection.json) и [общая PostgreSQL](3%20lab/SHARED_DATABASE.md).
- [Памятка к защите №4](4%20lab/DEFENSE.md) и [миграция старой схемы сессий](4%20lab/sql/01-refresh-session-timestamps.sql).
- [Метрики индекса и разбор реальных запросов](7%20lab/REPORT.md).

Проект перенесён из [исходного репозитория курса](https://sourcecraft.dev/geek-masters/web2026-geeks).
