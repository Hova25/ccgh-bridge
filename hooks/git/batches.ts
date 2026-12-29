// Well below the 32,767 characters Windows allows a command line, whatever the path lengths.
export const argumentBudget = 8000;

export const batches = ({ paths, budget }: { paths: string[]; budget: number }): string[][] =>
  paths.reduce<string[][]>((groups, path) => {
    const last = groups.at(-1);
    const used = last?.reduce((total, entry) => total + entry.length + 1, 0) ?? budget;

    if (last && used + path.length + 1 <= budget) last.push(path);
    else groups.push([path]);

    return groups;
  }, []);
