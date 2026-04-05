require('dotenv').config();
const { REST, Routes, SlashCommandBuilder } = require('discord.js');

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;

if (!token || !clientId || !guildId) {
    console.error('Hiányzik a DISCORD_TOKEN, CLIENT_ID vagy GUILD_ID a .env fájlból.');
    process.exit(1);
}

const commands = [
    new SlashCommandBuilder()
        .setName('panel')
        .setDescription('Kirakja a szolgálat panelt.'),
    new SlashCommandBuilder()
        .setName('aktivitas')
        .setDescription('Összesített aktivitás lekérdezése dátum szerint.')
        .addStringOption(option =>
            option.setName('start').setDescription('Kezdő dátum, pl. 2026-04-05').setRequired(true))
        .addStringOption(option =>
            option.setName('end').setDescription('Záró dátum, pl. 2026-04-10').setRequired(true)),
    new SlashCommandBuilder()
        .setName('aktiv-user')
        .setDescription('Egy felhasználó aktivitásának részletes lekérdezése.')
        .addUserOption(option =>
            option.setName('user').setDescription('A felhasználó').setRequired(true))
        .addStringOption(option =>
            option.setName('start').setDescription('Kezdő dátum, pl. 2026-04-05').setRequired(true))
        .addStringOption(option =>
            option.setName('end').setDescription('Záró dátum, pl. 2026-04-10').setRequired(true)),
].map(command => command.toJSON());

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
    try {
        console.log('Slash parancsok regisztrálása...');
        await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
        console.log('Sikeres parancsregisztráció.');
    } catch (error) {
        console.error(error);
    }
})();
