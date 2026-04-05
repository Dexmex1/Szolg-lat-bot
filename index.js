require('dotenv').config();

const {
    Client,
    GatewayIntentBits,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    Events,
    EmbedBuilder,
    PermissionsBitField,
} = require('discord.js');
const sqlite3 = require('sqlite3').verbose();

const TOKEN = process.env.DISCORD_TOKEN;
const LOG_CHANNEL_ID = process.env.LOG_CHANNEL_ID || '';
const MANAGER_ROLE_NAMES = (process.env.MANAGER_ROLE_NAMES || 'Menedzser,Főnök')
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);

if (!TOKEN) {
    console.error('Hiányzik a DISCORD_TOKEN a .env fájlból.');
    process.exit(1);
}

const db = new sqlite3.Database('./activity.db');

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userId TEXT,
        username TEXT,
        startTime INTEGER,
        endTime INTEGER,
        duration INTEGER
    )`);
});

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const activeSessions = new Map();

function hasManagerAccess(member) {
    if (!member) return false;
    if (member.permissions.has(PermissionsBitField.Flags.Administrator)) return true;
    return member.roles.cache.some(role => MANAGER_ROLE_NAMES.includes(role.name));
}

async function sendLog(guild, message) {
    if (!LOG_CHANNEL_ID) return;
    try {
        const channel = await guild.channels.fetch(LOG_CHANNEL_ID);
        if (channel) await channel.send(message);
    } catch (error) {
        console.error('Log küldési hiba:', error.message);
    }
}

client.once(Events.ClientReady, async () => {
    console.log(`Bejelentkezve: ${client.user.tag}`);
});

client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isButton()) return;

    const userId = interaction.user.id;
    const username = interaction.user.username;

    if (interaction.customId === 'start') {
        if (activeSessions.has(userId)) {
            return interaction.reply({ content: 'Már szolgálatban vagy!', ephemeral: true });
        }

        const startTime = Date.now();
        activeSessions.set(userId, startTime);

        await sendLog(
            interaction.guild,
            `🟢 **Szolgálat kezdés**\nFelhasználó: <@${userId}>\nNév: ${username}\nIdő: <t:${Math.floor(startTime / 1000)}:F>`
        );

        await interaction.reply({ content: '🟢 Szolgálat elindítva!', ephemeral: true });
        return;
    }

    if (interaction.customId === 'stop') {
        if (!activeSessions.has(userId)) {
            return interaction.reply({ content: 'Nem vagy szolgálatban!', ephemeral: true });
        }

        const startTime = activeSessions.get(userId);
        const endTime = Date.now();
        const duration = Math.floor((endTime - startTime) / 1000);

        activeSessions.delete(userId);

        db.run(
            `INSERT INTO sessions (userId, username, startTime, endTime, duration) VALUES (?, ?, ?, ?, ?)`,
            [userId, username, startTime, endTime, duration]
        );

        await sendLog(
            interaction.guild,
            `🔴 **Szolgálat vége**\nFelhasználó: <@${userId}>\nNév: ${username}\nKezdés: <t:${Math.floor(startTime / 1000)}:F>\nKilépés: <t:${Math.floor(endTime / 1000)}:F>\nIdőtartam: ${Math.floor(duration / 3600)} óra ${Math.floor((duration % 3600) / 60)} perc`
        );

        await interaction.reply({ content: `🔴 Szolgálat vége! Idő: ${Math.floor(duration / 60)} perc`, ephemeral: true });
        return;
    }

    if (interaction.customId === 'mytime') {
        db.get(`SELECT SUM(duration) as total FROM sessions WHERE userId = ?`, [userId], (err, row) => {
            if (err) {
                console.error(err);
                return interaction.reply({ content: 'Hiba történt a lekérdezésnél!', ephemeral: true });
            }

            const total = row?.total || 0;
            const hours = Math.floor(total / 3600);
            const minutes = Math.floor((total % 3600) / 60);

            return interaction.reply({
                content: `📊 Összes szolgálati időd: ${hours} óra ${minutes} perc`,
                ephemeral: true,
            });
        });
    }
});

client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'panel') {
        const embed = new EmbedBuilder()
            .setTitle('📊 Szolgálat Panel')
            .setDescription('Használd a gombokat a szolgálat kezeléséhez.')
            .setColor(0x00AE86);

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('start').setLabel('Szolgálat kezdés').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId('stop').setLabel('Szolgálat vége').setStyle(ButtonStyle.Danger),
            new ButtonBuilder().setCustomId('mytime').setLabel('Saját idő').setStyle(ButtonStyle.Primary)
        );

        await interaction.reply({ embeds: [embed], components: [row] });
        return;
    }

    if (interaction.commandName === 'aktivitas') {
        if (!hasManagerAccess(interaction.member)) {
            return interaction.reply({ content: 'Ehhez a lekérdezéshez nincs jogosultságod!', ephemeral: true });
        }

        const start = interaction.options.getString('start');
        const end = interaction.options.getString('end');

        const startTime = new Date(start).getTime();
        const endTime = new Date(end).getTime() + 24 * 60 * 60 * 1000 - 1;

        db.all(
            `SELECT username, userId, SUM(duration) as total
             FROM sessions
             WHERE startTime BETWEEN ? AND ?
             GROUP BY userId, username
             ORDER BY total DESC`,
            [startTime, endTime],
            (err, rows) => {
                if (err) {
                    console.error(err);
                    return interaction.reply({ content: 'Hiba történt a lekérdezésnél!', ephemeral: true });
                }

                if (!rows.length) {
                    return interaction.reply({ content: 'Nincs adat a megadott időszakra!', ephemeral: true });
                }

                let msg = `📊 Aktivitás ${start} - ${end}\n\n`;

                rows.forEach(r => {
                    const hours = Math.floor(r.total / 3600);
                    const minutes = Math.floor((r.total % 3600) / 60);
                    msg += `<@${r.userId}> - ${hours} óra ${minutes} perc\n`;
                });

                return interaction.reply({ content: msg, ephemeral: true });
            }
        );
        return;
    }

    if (interaction.commandName === 'aktiv-user') {
        if (!hasManagerAccess(interaction.member)) {
            return interaction.reply({ content: 'Ehhez a lekérdezéshez nincs jogosultságod!', ephemeral: true });
        }

        const user = interaction.options.getUser('user');
        const start = interaction.options.getString('start');
        const end = interaction.options.getString('end');

        const startTime = new Date(start).getTime();
        const endTime = new Date(end).getTime() + 24 * 60 * 60 * 1000 - 1;

        db.all(
            `SELECT startTime, endTime, duration
             FROM sessions
             WHERE userId = ? AND startTime BETWEEN ? AND ?
             ORDER BY startTime ASC`,
            [user.id, startTime, endTime],
            (err, rows) => {
                if (err) {
                    console.error(err);
                    return interaction.reply({ content: 'Hiba történt a lekérdezésnél!', ephemeral: true });
                }

                if (!rows.length) {
                    return interaction.reply({ content: 'Nincs adat a megadott felhasználóra és időszakra!', ephemeral: true });
                }

                let total = 0;
                let msg = `📊 ${user.username} aktivitása ${start} - ${end}\n\n`;

                rows.forEach((r, index) => {
                    total += r.duration;
                    const hours = Math.floor(r.duration / 3600);
                    const minutes = Math.floor((r.duration % 3600) / 60);
                    const startTs = Math.floor(r.startTime / 1000);
                    const endTs = Math.floor(r.endTime / 1000);
                    msg += `${index + 1}. <t:${startTs}:f> → <t:${endTs}:t> | ${hours} óra ${minutes} perc\n`;
                });

                msg += `\nÖsszesen: ${Math.floor(total / 3600)} óra ${Math.floor((total % 3600) / 60)} perc`;

                return interaction.reply({ content: msg, ephemeral: true });
            }
        );
        return;
    }
});

client.login(TOKEN);
