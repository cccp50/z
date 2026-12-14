import type { Board, ItemRepeat } from './types';
export function dateKey(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function nextOccurrence(repeat: ItemRepeat, after: string): string | null {
    if (repeat.kind === 'none')
        return null;
    const d = new Date(after + 'T12:00:00');
    if (isNaN(d.getTime()))
        return after;
    const plus = (days: number) => {
        const x = new Date(d);
        x.setDate(x.getDate() + days);
        return dateKey(x);
    };
    if (repeat.kind === 'daily')
        return plus(repeat.everyN);
    if (repeat.kind === 'weekly') {
        const x = new Date(d);
        for (let i = 0; i < 400; i++) {
            x.setDate(x.getDate() + 1);
            const wd = (x.getDay() + 6) % 7;
            if (wd === repeat.weekday) {
                if (repeat.everyNWeeks <= 1)
                    return dateKey(x);
                const diffDays = Math.round((x.getTime() - d.getTime()) / 86400000);
                if (diffDays % (7 * repeat.everyNWeeks) === 0)
                    return dateKey(x);
            }
        }
        return plus(7 * repeat.everyNWeeks);
    }
    if (repeat.kind === 'monthlyDay') {
        let x = new Date(d);
        for (let i = 0; i < 400; i++) {
            x = new Date(x.getFullYear(), x.getMonth() + repeat.everyNMonths, Math.min(repeat.day, 1), 12);
            const dim = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
            if (repeat.day <= dim) {
                x.setDate(repeat.day);
                if (dateKey(x) > after)
                    return dateKey(x);
            }
        }
        return null;
    }
    if (repeat.kind === 'nthWeekday') {
        let x = new Date(d);
        for (let i = 0; i < 400; i++) {
            x = new Date(x.getFullYear(), x.getMonth() + repeat.everyNMonths, 1, 12);
            const dim = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
            let count = 0;
            for (let day = 1; day <= dim; day++) {
                const wd = (new Date(x.getFullYear(), x.getMonth(), day).getDay() + 6) % 7;
                if (wd !== repeat.weekday)
                    continue;
                count++;
                const isNth = repeat.nth >= 0 ? count === repeat.nth : day > dim - 7;
                if (!isNth)
                    continue;
                const key = dateKey(new Date(x.getFullYear(), x.getMonth(), day));
                if (key > after)
                    return key;
            }
        }
        return null;
    }
    if (repeat.kind === 'yearly') {
        let x = new Date(d);
        for (let i = 0; i < 400; i++) {
            x = new Date(x.getFullYear() + 1, repeat.month, repeat.day, 12);
            if (dateKey(x) > after)
                return dateKey(x);
        }
        return null;
    }
    return null;
}
export function describeItemRepeat(r: ItemRepeat): string {
    const wd = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
    const wdA = ['понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу', 'воскресенье'];
    switch (r.kind) {
        case 'none': return '';
        case 'daily': return r.everyN === 1 ? 'каждый день' : `каждые ${r.everyN} дня`;
        case 'weekly': return r.everyNWeeks === 1 ? `каждую ${wdA[r.weekday]}` : `каждые ${r.everyNWeeks} недели по ${wdA[r.weekday]}`;
        case 'nthWeekday': {
            const nthName = r.nth === -1 ? 'последний' : `${r.nth}-й`;
            const every = r.everyNMonths === 1 ? 'месяца' : `${r.everyNMonths} мес`;
            return `каждый ${nthName} ${wd[r.weekday]} ${every}`;
        }
        case 'monthlyDay': return r.everyNMonths === 1 ? `каждого ${r.day}-го числа` : `каждые ${r.everyNMonths} мес ${r.day}-го числа`;
        case 'yearly': return `ежегодно ${r.day}.${r.month + 1}`;
        case 'after': return 'после выполнения другой задачи';
    }
}
export function resolveAfterBase(base: string, boards: Record<string, Board>, now = Date.now()): number | null {
    const parts = base.split(':');
    if (parts[0] === 'item' && parts.length >= 3) {
        const cardId = parts[1];
        const itemId = parts[2];
        for (const b of Object.values(boards)) {
            const card = b.cards.find((c) => c.id === cardId);
            if (!card || card.data.kind !== 'todo')
                continue;
            const item = card.data.items.find((it) => it.id === itemId);
            if (!item)
                continue;
            if (item.doneDates?.length) {
                const last = item.doneDates[item.doneDates.length - 1];
                return new Date(last + 'T12:00:00').getTime();
            }
            if (item.done)
                return now;
            return null;
        }
        return null;
    }
    if (parts[0] === 'alarm' && parts.length >= 2) {
        const cardId = parts[1];
        for (const b of Object.values(boards)) {
            const card = b.cards.find((c) => c.id === cardId);
            if (card?.alarmAt)
                return new Date(card.alarmAt).getTime();
        }
        return null;
    }
    return null;
}
export function isAfterActivated(baseDoneTs: number | null, delayMinutes: number, now = Date.now()): boolean {
    if (baseDoneTs === null)
        return false;
    return now >= baseDoneTs + delayMinutes * 60000;
}
