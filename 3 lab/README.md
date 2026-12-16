# Отчёт по ЛР №3 · Java API и PostgreSQL

[Все работы](../README.md) · [← Предыдущая работа](../1-2%20lab/README.md) · [Следующая работа →](../4%20lab/README.md)

**Цель** — заменить файловое хранилище реляционной базой, разграничить доступ и сохранить операции со студентами из №2.

## Архитектура

Браузер и клиенты API обращаются к Spring Boot. Spring Security проверяет JWT и роль до вызова защищённого контроллера. Сервис применяет бизнес-правила, а репозиторий обращается к PostgreSQL через JPA и EclipseLink.

| Модуль | Назначение |
| --- | --- |
| [auth](src/main/java/dev/geeks/studentmanagement/auth/) | Регистрация, вход, обновление и отзыв сессий |
| [security](src/main/java/dev/geeks/studentmanagement/security/) | Проверка токена и доступа к маршрутам |
| [student](src/main/java/dev/geeks/studentmanagement/student/) | Контроллеры, модели, фильтры и операции со студентами |
| [config](src/main/java/dev/geeks/studentmanagement/config/) | Настройка JPA и создание первого администратора |
| [common](src/main/java/dev/geeks/studentmanagement/common/) | Общая обработка ошибок |

После регистрации пользователь получает роль `USER` и может читать данные. Запись разрешена роли `ADMIN`. Пароли хешируются с помощью BCrypt. При обновлении сессии сервер выдаёт новую пару JWT и отзывает прежний refresh-токен.

## Запуск

Нужны JDK 17, Maven и PostgreSQL. В подключении к локальному серверу PostgreSQL выполните для новой базы:

```sql
CREATE DATABASE student_management;
```

В каталоге `3 lab` создайте `.env` по [шаблону](.env.example). Укажите `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, а также имя, почту и пароль администратора в `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`. Для пустой базы добавьте строку `DB_DDL_GENERATION=create-or-extend-tables`. После создания схемы верните `none`. Для существующей общей базы следуйте [отдельной инструкции](SHARED_DATABASE.md).

В PowerShell выполните `.\start.ps1`. Скрипт читает `.env` перед запуском Maven. В Bash или Zsh загрузите переменные в текущий процесс из собственного файла с корректным синтаксисом оболочки. Значения со спецсимволами заключите в одинарные кавычки.

```bash
set -a
source ./.env
set +a
mvn spring-boot:run
```

Откройте [приложение](http://localhost:8080/) или [Swagger UI](http://localhost:8080/swagger-ui/index.html). Если секреты JWT пусты, приложение сохраняет созданные ключи в `data/`. Не добавляйте ключи и заполненный `.env` в Git. Изменение `ADMIN_PASSWORD` не переопределяет пароль существующей учётной записи.

## Контракт API

Защищённые методы принимают заголовок `Authorization: Bearer <accessToken>`.

| Метод | Маршрут | Доступ | Результат |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | публичный | USER и пара токенов, `201` |
| POST | `/api/auth/login` | публичный | пара токенов, `200` |
| POST | `/api/auth/refresh` | по refresh-токену | новая пара, `200` |
| POST | `/api/auth/logout` | по refresh-токену | отзыв refresh, `204` |
| GET | `/api/auth/me` | USER / ADMIN | имя и роль |
| GET | `/api/user/students` | USER / ADMIN | список и метаданные страницы |
| GET | `/api/user/students/{isu}` | USER / ADMIN | один студент |
| POST | `/api/admin/students` | ADMIN | создание, `201` |
| PUT | `/api/admin/students/{isu}` | ADMIN | полная замена, `200` |
| PATCH | `/api/admin/students/{isu}` | ADMIN | частичное изменение, `200` |
| DELETE | `/api/admin/students/{isu}` | ADMIN | удаление, `204` |
| QUERY | `/api/user/students` | USER / ADMIN | фильтрация через JSON |
| POST | `/api/user/students/search` | USER / ADMIN | альтернативный поиск через JSON |

Метод QUERY сохраняет контракт предыдущей работы. `QueryMethodFilter` направляет такой запрос на `/api/user/students/search`. Для инструментов без поддержки QUERY используйте POST `/api/user/students/search`. Маршруты чтения доступны USER и ADMIN, изменение данных — только через `/api/admin/students/**` для ADMIN.

### Пример создания / PUT

```json
{
  "ISU": 123456,
  "name": "Иванов Иван Иванович",
  "group": "P1234",
  "dormitory": 5,
  "room": 1234,
  "checkin_date": "2020-09-01",
  "is_foreign": false,
  "note": "Пример записи"
}
```

Ответы одного студента обёрнуты в `{"data": {...}}`. PUT требует все обязательные поля и совпадение ИСУ тела с ИСУ в адресе; отсутствующая заметка очищается.

PATCH может содержать только нужные поля:

```json
{ "room": 4321, "note": "" }
```

В PATCH отсутствующие или `null`-поля сохраняют прежнее значение; `note: ""` очищает заметку. Поля `ISU` в DTO PATCH нет, попытка его передать отклоняется.

### Фильтры, сортировка и страницы

```text
GET /api/user/students?group=P1234&is_foreign=false&sort=name,asc&page=0&size=10
```

Фильтры: `ISU`, `name`, `group`, `dormitory`, `room`, `is_foreign` (для Java-контракта также `isForeign`). Используется точное совпадение, без поиска подстроки.

Сортировка: `поле,asc` или `поле,desc`. Поля: `ISU`, `name`, `group`, `dormitory`, `room`, `checkinDate`, `isForeign`, `note`. По умолчанию — ИСУ по возрастанию; для стабильного порядка к другим полям добавляется ИСУ.

Нумерация страниц начинается с `0`, размер страницы — 1–100, по умолчанию `20`. Ответ списка:

```json
{
  "data": [],
  "page": 0,
  "size": 20,
  "totalElements": 0,
  "totalPages": 0
}
```

Для QUERY/POST search эти параметры передаются JSON-объектом, например `{"group":"P1234","page":0,"size":10}`.

## Проверка и вывод

Запустите `mvn test` из каталога работы. По умолчанию тесты используют H2 в памяти. Для проверки реальной PostgreSQL выберите отдельную тестовую базу.

| Сценарий | Ожидаемый результат |
| --- | --- |
| Запрос списка без токена | HTTP 401 |
| Создание студента от имени USER | HTTP 403 |
| Создание от имени ADMIN, затем повтор с тем же ИСУ | HTTP 201, затем 409 |
| Отправка записи с недопустимым полем формы | Ошибка валидации с указанием поля |
| Повторное использование отозванного refresh-токена | Новая пара токенов не выдаётся |

[Коллекция Postman](postman/Lab3.postman_collection.json) ([инструкция](bruno/README.md)) создаёт и удаляет тестовую запись с ИСУ `123456`. Используйте изолированную базу. [Памятка к защите](DEFENSE.md) разбирает выбор технологий.

**Итог.** Проверка прав сосредоточена на сервере. Один и тот же API обслуживает встроенный интерфейс и последующие клиенты на Vue и Nuxt.
