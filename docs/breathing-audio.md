# Звуки дыхательного тренажёра

Файлы находятся в `packages/web-client/public/sounds/breathing/`. Браузер запрашивает только выбранную дорожку с текущего домена. При замене файлов обновите параметр версии в `js/breathing/audio.js`, так как сервер долго кэширует статические ресурсы.

Записи природы и чаш опубликованы на Freesound под [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). За основу взяты [подготовленные фрагменты и список авторов](https://github.com/graphoflife/meditation-sounds/blob/main/CREDITS.md). Для тренажёра использованы 48-секундные циклы с выравниванием уровня. У фоновых записей конец плавно переходит в начало.

| Файл       | Источник                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| forest.mp3 | [Ветер в деревьях](https://freesound.org/people/deleted_user_229898/sounds/150174/) и [лесные птицы, bajko](https://freesound.org/people/bajko/sounds/385280/) |
| rain.mp3   | [AlanCat](https://freesound.org/people/AlanCat/sounds/383064/)                                                                                                 |
| waves.mp3  | [DylanTheFish](https://freesound.org/people/DylanTheFish/sounds/463250/)                                                                                       |
| birds.mp3  | [squashy555](https://freesound.org/people/squashy555/sounds/573080/)                                                                                           |
| fire.mp3   | [moxobna](https://freesound.org/people/moxobna/sounds/145774/)                                                                                                 |
| stream.mp3 | [borralbi](https://freesound.org/people/borralbi/sounds/337614/)                                                                                               |
| bowls.mp3  | [enhuber](https://freesound.org/people/enhuber/sounds/400819/), два удара с разной высотой                                                                     |
| music.mp3  | Оригинальная синтезированная мелодия BilateralBound                                                                                                            |

## Сигналы дыхания

Web Audio создаёт отдельный звук для каждой фазы. Его длительность зависит от числа счётов и темпа. После паузы звук продолжается с текущей позиции. Фон и сигналы регулируются независимо.

## Проверка

Запустите `node scripts/e2e/practice-audio.js http://localhost:3000` на работающем сервере. Тест использует Web Audio для измерения сигнала в браузере. Он проверяет загрузку по требованию, восемь дорожек, раздельную громкость, сохранение выбора, паузу и затухание. Тест также измеряет высоту сигналов на вдохе, задержке и выдохе.
